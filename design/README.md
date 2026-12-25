# poinderecharge Design

- **Schrift (festgelegt):** Poppins (Titel, Buttons, Logo-Schriftzug) und Inter (Texte, Zahlen), beide von Google Fonts.
- **Farben:** siehe `farbpalette.png`, als Werte in `tokens.json` und `tokens.css`.
- **Logo:** siehe `assets/logo/`.

## Regeln
- Auf Grün `#1DB954` immer dunkle Schrift `#0B3B2E`, nie Weiß (Kontrast nur 2,6 : 1).
- Weiße Schrift nur auf Grün dunkel `#0F7534` oder Dunkelgrün `#0B3B2E`.
- Kontrast nach WCAG AA (mindestens 4,5 : 1 für Text): Grün dunkel war bis Dezember 2026 `#12823B` und Info-Blau `#2F80ED`; beide wurden abgedunkelt, weil grüne und blaue Chips mit hellem Hintergrund (Grün dunkel auf `bg-gp-green/15`, Weiß auf Blau) darunter lagen.
- Gelb `#FFC93C` immer mit Dunkelgrün kombinieren, vor allem für das Treueprogramm greenpoint.
- Statusfarben für Stationen: Grün = verfügbar, Orange = wenige Akkus, Rot = geschlossen, Blau = eigener Standort.
