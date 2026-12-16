"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Fragment, useEffect, useState, type FormEvent } from "react";
import { BackendError, HOSTED_DEMO } from "@/lib/backend";
import { ADMIN_HOME } from "@/lib/config";
import { STATIONS_APP } from "@/lib/variant";
import { stationsAppHome } from "./stations-app-gate";
import { useErrorMessage } from "@/lib/hooks";
import { LEGAL_PATHS } from "@/lib/legal/content";
import { safeNextPath } from "@/lib/next-path";
import { normalizeEmail, type Contact } from "@shared/contact";
import { DEFAULT_PHONE_COUNTRY, PHONE_COUNTRIES, phoneWithCountry } from "@/lib/countries";
import { format } from "@/lib/i18n/format";
import { PIN_LENGTH } from "@shared/pin";
import type { Profile, UserRole } from "@shared/types";
import { useApp } from "./app-provider";
import { isOffline } from "@/lib/offline/connectivity";
import { useQueuedSwaps } from "@/lib/offline/hooks";
import { CountryPicker } from "./country-picker";
import { useI18n } from "./i18n-provider";
import { MailIcon, PhoneIcon } from "./icons";
import { OtpInput } from "./otp-input";
import { Turnstile } from "./turnstile";
import { runsOperator } from "@shared/operators";
import { cleanFleetName, FLEET_NAME_MAX } from "@shared/fleet";
import type { MerchantShopInput } from "@shared/merchants";
import { EMPTY_SHOP, ShopFields, useShopProblem } from "./merchants/shop-fields";

// On the public site the demo only offers the customer view (anyone could otherwise "log in" as admin).
// The stations app (src/lib/variant.ts) only offers the station staff and the admin.
const DEMO_ROLES: UserRole[] = HOSTED_DEMO ? ["customer"] : STATIONS_APP ? ["operator", "admin"] : ["customer", "operator", "fleet_manager", "driver", "merchant", "admin"];

/**
 * "pin": everyday login with phone number or e-mail address, and PIN.
 * "register" / "reset": the number or address is confirmed by a code (SMS or
 * e-mail) and a PIN is chosen (same steps for a new account and a forgotten PIN;
 * only the title differs).
 */
type Mode = "pin" | "register" | "reset";

/** Whether the person signs in with a phone number or an e-mail address. */
type Method = Contact["kind"];

const digits = (value: string, max: number) => value.replace(/\D/g, "").slice(0, max);

/**
 * fleet: the fleet manager registration (/flotte/inscription). Only the "register" steps, plus
 * the fleet name; the account is a fleet manager account with a fleet waiting for an admin.
 * merchant: the shop registration (/marchand/inscription), the same with the shop's name,
 * phone, address and pin; the account is a merchant account with a shop waiting for an admin.
 */
export function LoginForm({ fleet = false, merchant = false, startSignup = false }: { fleet?: boolean; merchant?: boolean; startSignup?: boolean }) {
  const { t, locale } = useI18n();
  const { backend } = useApp();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  // Swaps kept on this phone without network wait for their staff to sign in again.
  const queued = useQueuedSwaps().filter((q) => q.status === "pending").length;
  const shopProblem = useShopProblem();
  // Fleet and shop registrations only have the "register" steps.
  const signup = fleet || merchant;
  const [mode, setMode] = useState<Mode>(signup || startSignup ? "register" : "pin");
  const [fleetName, setFleetName] = useState("");
  const [shop, setShop] = useState<MerchantShopInput>(EMPTY_SHOP);
  const [method, setMethod] = useState<Method>("phone");
  const [country, setCountry] = useState(DEFAULT_PHONE_COUNTRY);
  const [phoneInput, setPhoneInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  /** Number or address the code was sent to; set once the code is on its way. */
  const [codeSentTo, setCodeSentTo] = useState<Contact | null>(null);
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [demoRole, setDemoRole] = useState<UserRole>(DEMO_ROLES[0]);
  /** New accounts must accept the terms and the privacy policy before the SMS code is sent. */
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Turnstile (worker/ip-limits.ts): its site key when the Worker asks for the check, and the current token. */
  const [captchaKey, setCaptchaKey] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  useEffect(() => {
    backend.captchaSiteKey().then(setCaptchaKey, () => setCaptchaKey(null));
  }, [backend]);
  /** Sends a code with the current token; a token is good once, so the widget checks again after. */
  async function sendWithCaptcha(to: string) {
    try {
      await backend.sendCode(to, captcha ?? undefined);
    } finally {
      if (captchaKey) setCaptchaReset((n) => n + 1);
    }
  }
  /** The server asked for the robot check before the next PIN login (worker/security.ts, after failed tries). */
  const [loginCaptcha, setLoginCaptcha] = useState(false);
  const captchaWidget = captchaKey ? <Turnstile siteKey={captchaKey} lang={locale} resetKey={captchaReset} onToken={setCaptcha} /> : null;
  const [error, setError] = useState<string | null>(null);

  function switchMode(next: Mode) {
    setMode(next);
    setCodeSentTo(null);
    setCode("");
    setPin("");
    setPinConfirm("");
    setAccepted(false);
    setError(null);
  }

  function contactOrError(): Contact | null {
    if (method === "email") {
      const email = normalizeEmail(emailInput);
      if (!email) setError(t.login.invalidEmail);
      return email ? { kind: "email", value: email } : null;
    }
    const phone = phoneWithCountry(country, phoneInput);
    if (!phone) setError(t.login.invalidPhone);
    return phone ? { kind: "phone", value: phone } : null;
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function done(profile: Profile) {
    // Next.js keeps this page's state for back navigation, so start fresh next time.
    setPhoneInput("");
    setEmailInput("");
    setFleetName("");
    setShop(EMPTY_SHOP);
    switchMode(signup ? "register" : "pin");
    // Customers go back to the page that sent them here (/login?next=/station?id=…), read
    // from the address bar because the page is static.
    const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
    router.push(
      // The stations app opens on the station screens, for admins too (its gate checks the rest).
      STATIONS_APP
        ? stationsAppHome(profile)
        : profile.role === "admin"
        ? ADMIN_HOME
        : // Signed in without network: straight to the station screens, the ones that work offline.
          runsOperator(profile) && !isOffline()
          ? "/exploitant"
          : profile.role === "operator"
            ? "/operator"
            : profile.role === "driver"
              ? "/chauffeur"
              : profile.role === "fleet_manager"
                ? "/flotte"
                : profile.role === "merchant"
                  ? "/marchand"
                  : (next ?? "/"),
    );
  }

  function signIn(e: FormEvent) {
    e.preventDefault();
    const contact = contactOrError();
    if (!contact) return;
    void run(async () => {
      const token = loginCaptcha ? (captcha ?? undefined) : undefined;
      try {
        done(await backend.signIn(contact.value, pin, demoRole, token));
      } catch (err) {
        if (err instanceof BackendError && err.code === "captcha_required") setLoginCaptcha(true);
        throw err;
      } finally {
        // A token is good once: the widget checks again for the next try.
        if (token) setCaptchaReset((n) => n + 1);
      }
    });
  }

  function sendCode(e: FormEvent) {
    e.preventDefault();
    if (mode === "register" && !accepted) {
      setError(t.legal.mustAccept);
      return;
    }
    if (fleet && !cleanFleetName(fleetName)) {
      setError(t.fleet.nameInvalid);
      return;
    }
    const wrongShop = merchant ? shopProblem(shop) : null;
    if (wrongShop) {
      setError(wrongShop);
      return;
    }
    const contact = contactOrError();
    if (!contact) return;
    void run(async () => {
      await sendWithCaptcha(contact.value);
      setCodeSentTo(contact);
    });
  }

  function register(e: FormEvent) {
    e.preventDefault();
    if (!codeSentTo) return;
    if (pin !== pinConfirm) {
      setError(t.login.pinMismatch);
      return;
    }
    void run(async () =>
      done(
        fleet
          ? await backend.registerFleetManager(codeSentTo.value, code, pin, cleanFleetName(fleetName) ?? "")
          : merchant
            ? await backend.registerMerchant(codeSentTo.value, code, pin, { ...shop, name: shop.name.trim(), address: shop.address.trim() })
            : await backend.register(codeSentTo.value, code, pin, demoRole),
      ),
    );
  }

  const input =
    "w-full rounded-xl border border-gp-border bg-gp-surface px-4 py-3 text-base outline-none focus:border-gp-green-dark dark:border-white/15";
  const button = "w-full rounded-full bg-gp-green-dark px-4 py-3 font-semibold text-white shadow-sm disabled:opacity-50";
  const link = "w-full text-sm font-medium text-gp-green-dark dark:text-gp-green";

  // Phone or e-mail: the switch picks which field is shown; both keep what was typed.
  const methodSwitch = (
    <div role="radiogroup" aria-label={t.login.method} className="grid grid-cols-2 gap-2">
      {(
        [
          ["phone", t.login.byPhone, PhoneIcon],
          ["email", t.login.byEmail, MailIcon],
        ] as const
      ).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={method === value}
          onClick={() => {
            setMethod(value);
            setError(null);
          }}
          className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
            method === value
              ? "border-gp-green-dark bg-gp-green-dark/10 text-gp-green-dark dark:border-gp-green dark:bg-gp-green/10 dark:text-gp-green"
              : "border-gp-border text-gp-muted dark:border-white/15 dark:text-zinc-400"
          }`}
        >
          <Icon size={18} />
          {label}
        </button>
      ))}
    </div>
  );

  const contactField =
    method === "phone" ? (
      <div className="space-y-1.5">
        <label htmlFor="login-phone" className="block text-sm font-medium">
          {t.login.phone}
        </label>
        <div className="flex gap-2">
          <CountryPicker countries={PHONE_COUNTRIES} value={country} onChange={setCountry} />
          <input
            id="login-phone"
            className={`${input} min-w-0 flex-1`}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder={country.example}
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            required
          />
        </div>
      </div>
    ) : (
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">{t.login.email}</span>
        <input
          className={input}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t.login.emailPlaceholder}
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
          required
        />
      </label>
    );

  const pinField = (label: string, value: string, onChange: (v: string) => void, autoComplete: string) => (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <input
        className={`${input} tracking-[0.4em]`}
        type="password"
        inputMode="numeric"
        autoComplete={autoComplete}
        maxLength={PIN_LENGTH}
        value={value}
        onChange={(e) => onChange(digits(e.target.value, PIN_LENGTH))}
        required
      />
    </label>
  );

  const legalLink = (href: string, label: string) => (
    // A new tab keeps the number typed so far.
    <a href={href} target="_blank" rel="noopener" className="font-medium text-gp-green-dark underline dark:text-gp-green">
      {label}
    </a>
  );
  const acceptText = t.legal.accept.split(/(\{terms\}|\{privacy\})/).map((part, i) => (
    <Fragment key={i}>
      {part === "{terms}"
        ? legalLink(LEGAL_PATHS.terms, t.legal.acceptTerms)
        : part === "{privacy}"
          ? legalLink(LEGAL_PATHS.privacy, t.legal.acceptPrivacy)
          : part}
    </Fragment>
  ));

  const roleField = !signup && backend.mode === "demo" && DEMO_ROLES.length > 1 && (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{t.demo.role}</span>
      <select className={input} value={demoRole} onChange={(e) => setDemoRole(e.target.value as UserRole)}>
        {DEMO_ROLES.map((r) => (
          <option key={r} value={r}>
            {t.roles[r]}
          </option>
        ))}
      </select>
    </label>
  );

  const tab = (target: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === target}
      onClick={() => mode !== target && switchMode(target)}
      className={`flex-1 rounded-full py-2 text-sm font-semibold transition-colors ${
        mode === target ? "bg-gp-surface text-gp-forest shadow-sm dark:text-zinc-50" : "text-gp-muted dark:text-zinc-400"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      {/* Brand band at the top, like the splash screen. */}
      <div className="flex flex-col items-center gap-3 bg-gp-forest px-6 pb-14 pt-10 text-center text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" width={64} height={64} className="h-16 w-16" />
        <h1 className="text-2xl font-bold">
          {codeSentTo
            ? t.ui.auth.otpTitle
            : fleet
              ? t.fleet.registerTitle
              : merchant
                ? t.merchant.registerTitle
                : mode === "reset"
                  ? t.login.resetTitle
                  : STATIONS_APP
                    ? t.stationsApp.signInTitle
                    : t.ui.auth.welcome}
        </h1>
        <p className="max-w-xs text-sm text-white/75">
          {codeSentTo
            ? format(codeSentTo.kind === "email" ? t.login.codeSentEmail : t.login.codeSentSms, { contact: codeSentTo.value })
            : fleet
              ? t.fleet.registerIntro
              : merchant
                ? t.merchant.registerIntro
                : mode === "pin"
                ? STATIONS_APP
                  ? t.stationsApp.signInText
                  : t.ui.auth.welcomeText
                : t.login.codeIntro}
        </p>
      </div>

      <div className="mx-auto -mt-8 w-full max-w-sm flex-1 space-y-4 rounded-t-3xl bg-background px-6 pb-8 pt-6">
        {!signup && !codeSentTo && mode === "pin" && queued > 0 && (
          <p role="status" className="rounded-xl bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
            {t.offline.loginPending(queued)}
          </p>
        )}
        {!signup && !codeSentTo && mode !== "reset" && (
          <div role="tablist" className="flex rounded-full bg-gp-border/60 p-1 dark:bg-white/10">
            {tab("pin", t.ui.auth.tabLogin)}
            {tab("register", t.ui.auth.tabRegister)}
          </div>
        )}

        {mode === "pin" ? (
          <form onSubmit={signIn} className="space-y-4">
            {methodSwitch}
            {contactField}
            {pinField(t.login.pin, pin, setPin, "current-password")}
            {roleField}
            {loginCaptcha && captchaWidget}
            <div className="text-right">
              <button type="button" className="text-sm font-medium text-gp-green-dark dark:text-gp-green" onClick={() => switchMode("reset")}>
                {t.login.forgotPin}
              </button>
            </div>
            <button type="submit" className={button} disabled={busy || pin.length < PIN_LENGTH || (loginCaptcha && !!captchaKey && !captcha)}>
              {t.login.signIn}
            </button>
            {/* Fleets and shops sign up in the full app, not in the stations app. */}
            {!STATIONS_APP && (
              <>
                <Link href="/flotte/inscription" className={`${link} flex min-h-11 items-center justify-center text-center`}>
                  {t.fleet.registerLink}
                </Link>
                <Link href="/marchand/inscription" className={`${link} flex min-h-11 items-center justify-center text-center`}>
                  {t.merchant.registerLink}
                </Link>
              </>
            )}
          </form>
        ) : !codeSentTo ? (
          <form onSubmit={sendCode} className="space-y-4">
            {fleet && (
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">{t.fleet.fleetName}</span>
                <input
                  className={input}
                  autoComplete="organization"
                  maxLength={FLEET_NAME_MAX}
                  value={fleetName}
                  onChange={(e) => setFleetName(e.target.value)}
                  required
                />
              </label>
            )}
            {merchant && <ShopFields value={shop} onChange={setShop} inputClass={input} />}
            {merchant && <h2 className="pt-2 text-base font-semibold">{t.merchant.loginTitle}</h2>}
            {methodSwitch}
            {contactField}
            {mode === "register" && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 shrink-0 accent-gp-green-dark"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  required
                />
                <span>{acceptText}</span>
              </label>
            )}
            {captchaWidget}
            <button type="submit" className={button} disabled={busy || (mode === "register" && !accepted) || (!!captchaKey && !captcha)}>
              {t.login.sendCode}
            </button>
            {mode === "reset" && (
              <button type="button" className={link} onClick={() => switchMode("pin")}>
                {t.login.backToLogin}
              </button>
            )}
            {signup && (
              <Link href="/login" className={`${link} flex min-h-11 items-center justify-center text-center`}>
                {fleet ? t.fleet.backToLogin : t.merchant.backToLogin}
              </Link>
            )}
          </form>
        ) : (
          <form onSubmit={register} className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium">{t.ui.auth.otpHint}</p>
              <OtpInput length={6} value={code} onChange={setCode} label={t.login.code} autoFocus />
              <ResendCode onResend={() => sendWithCaptcha(codeSentTo.value)} />
              {captchaWidget}
            </div>
            <h2 className="pt-2 text-base font-semibold">{t.ui.auth.choosePin}</h2>
            {pinField(t.login.newPin, pin, setPin, "new-password")}
            {pinField(t.login.confirmPin, pinConfirm, setPinConfirm, "new-password")}
            <p className="text-xs text-gp-muted">{t.login.pinHint}</p>
            {roleField}
            <button
              type="submit"
              className={button}
              disabled={busy || code.length < 6 || pin.length < PIN_LENGTH || pinConfirm.length < PIN_LENGTH}
            >
              {fleet ? t.fleet.registerSubmit : merchant ? t.merchant.registerSubmit : t.login.confirm}
            </button>
            <button
              type="button"
              className={link}
              onClick={() => {
                setCodeSentTo(null);
                setCode("");
              }}
            >
              {t.login.changeContact}
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** Seconds before a new code may be asked for. */
const RESEND_SECONDS = 30;

/** "Resend code" link with a countdown, under the code boxes. */
function ResendCode({ onResend }: { onResend: () => Promise<void> }) {
  const { t } = useI18n();
  const errorMessage = useErrorMessage();
  const [left, setLeft] = useState(RESEND_SECONDS);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (left <= 0) return;
    const id = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(id);
  }, [left]);

  return (
    <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {left > 0 ? (
        <span className="text-gp-muted">{format(t.ui.auth.resendIn, { s: left })}</span>
      ) : (
        <button
          type="button"
          className="font-medium text-gp-green-dark dark:text-gp-green"
          onClick={() => {
            setLeft(RESEND_SECONDS);
            setNote(null);
            onResend().then(
              () => setNote(t.ui.auth.resent),
              (err) => setNote(errorMessage(err)),
            );
          }}
        >
          {t.ui.auth.resend}
        </button>
      )}
      {note && <span className="text-gp-muted">{note}</span>}
    </p>
  );
}

/** /login: "?inscription=1" (the home's "Create my account") opens on the sign-up tab. */
export function LoginPageForm() {
  const params = useSearchParams();
  return <LoginForm startSignup={params.get("inscription") === "1"} />;
}
