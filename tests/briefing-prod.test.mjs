import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("harmonogram i polecenie produkcyjne wskazują właściwy endpoint oraz wspólny skrypt", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(config.crons, [{ path: "/api/cron/morning", schedule: "0 5 * * *" }]);
  assert.equal(config.$schema, "https://openapi.vercel.sh/vercel.json");
  const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(scripts["briefing:prod"], `${scripts["briefing:test"]} --prod`);
});

test("skrypt produkcyjny: APP_URL, autoryzacja, błędy i brak ujawniania sekretów", async t => {
  const scenarios = [
    { name: "adres Vercel", appUrl: "https://app-test.vercel.app", origin: "https://app-test.vercel.app" },
    { name: "własna domena z końcowym ukośnikiem", appUrl: " https://briefing.example.test/ ", origin: "https://briefing.example.test" },
    { name: "test lokalny ignoruje APP_URL", prod: false, appUrl: "https://app-test.vercel.app", origin: "http://localhost:3000" },
    { name: "brak APP_URL", appUrl: "", error: /Brak zmiennej APP_URL/ },
    { name: "zły adres", appUrl: "not-an-address", error: /Nieprawidłowy APP_URL/ },
    { name: "HTTP nie wysyła sekretu", appUrl: "http://app-test.vercel.app", error: /Nieprawidłowy APP_URL/ },
    { name: "parametry w URL odrzucane", appUrl: "https://app-test.vercel.app/?secret=never-print", error: /Nieprawidłowy APP_URL/ },
    { name: "dane logowania w URL odrzucane", appUrl: "https://user:never-print@app-test.vercel.app", error: /Nieprawidłowy APP_URL/ },
    { name: "ścieżka w APP_URL odrzucana", appUrl: "https://app-test.vercel.app/briefings", error: /Nieprawidłowy APP_URL/ },
    { name: "fragment w URL odrzucany", appUrl: "https://app-test.vercel.app/#never-print", error: /Nieprawidłowy APP_URL/ },
    { name: "serwer produkcyjny nie odpowiada", appUrl: "https://app-test.vercel.app", origin: "https://app-test.vercel.app", networkError: true, error: /Nie udało się wywołać aplikacji z APP_URL/ },
    { name: "odmowa dostępu", appUrl: "https://app-test.vercel.app", origin: "https://app-test.vercel.app", httpStatus: 401, error: /Status odpowiedzi: 401[\s\S]*Brak dostępu/ },
    { name: "zapisana awaria źródeł", appUrl: "https://app-test.vercel.app", origin: "https://app-test.vercel.app", httpStatus: 502, error: /Status odpowiedzi: 502[\s\S]*Status briefingu: błąd[\s\S]*Brak danych źródłowych/ },
  ];
  for (const scenario of scenarios) await t.test(scenario.name, () => {
    // Loader i HTTP są zastąpione: test nie czyta .env.local ani nie wywołuje produkcji.
    const bootstrap = `import {syncBuiltinESMExports} from 'node:module';
      import assert from 'node:assert/strict';
      const scenario = ${JSON.stringify(scenario)};
      process.loadEnvFile = path => { assert.ok(String(path).endsWith('/.env.local')); process.env.CRON_SECRET = 'synthetic-cli-secret'; process.env.APP_URL = scenario.appUrl; }; syncBuiltinESMExports();
      if (scenario.prod !== false) process.argv.push('--prod');
      let called = false;
      process.on('exit', () => { if (called !== Boolean(scenario.origin)) process.exitCode = 9; });
      globalThis.fetch = async (url, options) => {
        called = true;
        assert.equal(url, scenario.origin + '/api/cron/morning');
        assert.equal(options.method, 'GET');
        assert.deepEqual(options.headers, {Authorization: 'Bearer synthetic-cli-secret'});
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal instanceof AbortSignal);
        if (scenario.networkError) throw Error('private-error');
        if (scenario.httpStatus === 401) return Response.json({error:'Brak dostępu.'}, {status:401});
        return Response.json({summary:{time:'03.12.2026, 06:00:00 UTC+01:00 (Europe/Warsaw)'}, briefing:{content:scenario.httpStatus === 502 ? 'Brak danych źródłowych.' : 'Testowa treść briefingu.', status:scenario.httpStatus === 502 ? 'błąd' : 'ok', trigger_type:'ręcznie'}}, {status:scenario.httpStatus ?? 200});
      };
      await import('./scripts/briefing-test.mjs');`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", bootstrap], { encoding: "utf8", timeout: 5000 });
    assert.equal(result.error, undefined);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, scenario.error ? 1 : 0, output);
    assert.doesNotMatch(output, /synthetic-cli-secret|never-print|private-error/);
    assert.match(output, scenario.error ?? /Status odpowiedzi: 200[\s\S]*Wyzwalacz: ręcznie[\s\S]*Testowa treść briefingu/);
    if (!scenario.error) assert.match(output, /Godzina:.*06:00:00 UTC\+01:00 \(Europe\/Warsaw\)/);
  });
});
