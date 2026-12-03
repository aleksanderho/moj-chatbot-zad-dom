import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("webhook:test: przykład, lokalny POST, sekrety i czytelne błędy", async t => {
  const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(scripts["webhook:test"], "node scripts/webhook-test.mjs");
  assert.equal(scripts["webhook:test:bad-secret"], `${scripts["webhook:test"]} --bad-secret`);
  assert.equal(scripts["webhook:test:bad-data"], `${scripts["webhook:test"]} --bad-data`);
  assert.equal(scripts["webhook:test:repeat"], `${scripts["webhook:test"]} --repeat`);
  for (const scenario of [
    { name: "poprawny zapis" },
    { name: "brak pliku", fileError: true, error: /wczytać pliku .env.local/ },
    { name: "brak sekretu", missingSecret: true, error: /Brak zmiennej WEBHOOK_SECRET/ },
    { name: "brak serwera", networkError: true, error: /Serwer http:\/\/localhost:3000 nie odpowiada/ },
    { name: "401", status: 401, error: /Status odpowiedzi: 401[\s\S]*Brak dostępu/ },
    { name: "odpowiedź nie jest JSON", invalidJson: true, error: /nie zawiera treści notatki/ },
    { name: "błędny sekret daje oczekiwane 401", mode: "--bad-secret", status: 401, expected: /Status odpowiedzi: 401[\s\S]*Test przeszedł/ },
    { name: "brak type daje oczekiwane 400", mode: "--bad-data", status: 400, expected: /Status odpowiedzi: 400[\s\S]*Test przeszedł/ },
    { name: "przyjęcie złego sekretu oblewa test", mode: "--bad-secret", error: /oczekiwano HTTP 401, otrzymano HTTP 200/ },
    { name: "401 zamiast walidacji danych oblewa test", mode: "--bad-data", status: 401, error: /oczekiwano HTTP 400, otrzymano HTTP 401/ },
    { name: "dwie próby, ten sam wpis i pominięty model", mode: "--repeat", expected: /Próba 1\/2[\s\S]*Powtórzenie: nie[\s\S]*Próba 2\/2[\s\S]*Powtórzenie: tak[\s\S]*Model wywołany w tej próbie: nie[\s\S]*Test przeszedł: dwa wywołania/ },
    { name: "ponowny model oblewa test", mode: "--repeat", duplicateModel: true, error: /drugie wywołanie nie zwróciło tego samego wyniku/ },
    { name: "nowy wpis oblewa test", mode: "--repeat", duplicateRow: true, error: /drugie wywołanie nie zwróciło tego samego wyniku/ },
  ]) await t.test(scenario.name, () => {
    // Żadnego odczytu prawdziwego .env.local ani połączenia z aplikacją użytkownika.
    const bootstrap = `import {syncBuiltinESMExports} from 'node:module';
      import assert from 'node:assert/strict';
      const scenario = ${JSON.stringify(scenario)};
      process.argv = ['node', 'scripts/webhook-test.mjs', ...(scenario.mode ? [scenario.mode] : [])];
      process.loadEnvFile = path => {
        assert.ok(String(path).endsWith('/.env.local'));
        if (scenario.fileError) throw Error('private-error');
        process.env.WEBHOOK_SECRET = scenario.missingSecret ? '' : 'synthetic-cli-secret';
      }; syncBuiltinESMExports();
      let called = false;
      let count = 0;
      let eventId;
      process.on('exit', () => { if (called !== !(scenario.fileError || scenario.missingSecret)) process.exitCode = 9; });
      globalThis.fetch = async (url, options) => {
        called = true;
        count++;
        assert.equal(url, 'http://localhost:3000/api/webhook');
        assert.equal(options.method, 'POST');
        assert.deepEqual(options.headers, {Authorization:scenario.mode === '--bad-secret' ? 'Bearer invalid-webhook-test' : 'Bearer synthetic-cli-secret', 'Content-Type':'application/json'});
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal instanceof AbortSignal);
        const event = { event_id:'evt-101', type:'nowa_opinia', data:{klient:'Irena Sowa', ocena:2, tresc:'Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.'} };
        if (scenario.mode === '--bad-data') delete event.type;
        if (scenario.mode === '--repeat') {
          const currentId = JSON.parse(options.body).event_id;
          assert.match(currentId, /^evt-repeat-[a-f0-9-]+$/);
          if (count === 1) eventId = currentId; else assert.equal(currentId, eventId);
          event.event_id = eventId;
        }
        assert.deepEqual(JSON.parse(options.body), event);
        if (scenario.networkError) throw Error('private-error');
        if (scenario.status) return Response.json({error:scenario.status === 400 ? 'Brak pola type.' : 'Brak dostępu.'}, {status:scenario.status});
        if (scenario.invalidJson) return new Response('not-json');
        return Response.json({alreadyExists:count === 2, modelInvoked:count === 1 || Boolean(scenario.duplicateModel), briefing:{id:scenario.duplicateRow && count === 2 ? 2 : 1, content:'Testowa reakcja na opinię.', status:'ok', trigger_type:'webhook', created_at:'2026-12-03T05:00:00Z'}});
      };
      await import('./scripts/webhook-test.mjs');`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", bootstrap], { encoding: "utf8", timeout: 5000 });
    assert.equal(result.error, undefined);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, scenario.error ? 1 : 0, output);
    assert.doesNotMatch(output, /synthetic-cli-secret|invalid-webhook-test|private-error/);
    assert.match(output, scenario.error ?? scenario.expected ?? /Status odpowiedzi: 200[\s\S]*Wyzwalacz: webhook[\s\S]*Testowa reakcja na opinię/);
    if (!scenario.error && !scenario.mode) assert.match(output, /06:00:00 UTC\+01:00 \(Europe\/Warsaw\)/);
  });
});
