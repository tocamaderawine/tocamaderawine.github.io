# Tests

Two checks. Neither one talks to the live tower.

## Count math, search, QR codes, and the relay's log line

From the repo root:

```bash
npm install
npm test
```

That runs `test/count-math.test.js` (house count, slot count, wine moves, by-the-glass grabs, Received), `test/qr.test.js` (a slot link scans back to the same address), and `test/relay-log.test.mjs` (a Toast line stores the same wine key the site would).

## Database rules

Needs Java (the Firebase emulator). This does not use the live project:

```bash
npm install
npm run test:rules
```

`test/rules.test.mjs` loads `firebase-rules.json` in the emulator and checks what a signed-out phone, an anonymous phone, and a manager can and cannot write. The file Benjamin pastes into the Firebase console is that same `firebase-rules.json`. The tests pass against the file in the repo; they do not prove the console copy matches until he publishes it.
