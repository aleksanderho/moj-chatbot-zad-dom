import { mockAuth } from "./auth-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createSearchKnowledgeTool, searchKnowledge } from "../lib/search-knowledge.ts";
import { createTaskBudget } from "../app/api/chat/task-budget.mjs";
import { authResponse, cookieName, issueSession, otherUser, testUser } from "./auth-fixtures.mjs";
import { POST } from "../app/api/agent/route.ts";
import { systemPrompt } from "../app/api/chat/instructions.mjs";

test("searchKnowledge: sesja, model, RPC, kolejność, pusta baza i błędy", async () => {

  process.env.OPENROUTER_API_KEY="test-key";
  process.env.OPENROUTER_EMBEDDING_MODEL="openai/text-embedding-3-small";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  const original=globalThis.fetch;
  const calls=[];
  let fail=false,empty=false,dimension=1536;
  globalThis.fetch=mockAuth(async(input,options={})=>{
    const url=new URL(typeof input==="string"?input:input.url??String(input));
    const body=JSON.parse(options.body);
    calls.push({url,body});
    if(url.hostname!=="auth-test.example.test") {
      assert.equal(body.model,"openai/text-embedding-3-small");
      assert.deepEqual(body.input,["Ile kosztuje plan?"]);
      return Response.json({object:"list",model:body.model,data:[{object:"embedding",index:0,embedding:Array(dimension).fill(0.1)}],usage:{prompt_tokens:5,total_tokens:5}});
    }
    assert.equal(new Headers(options.headers).get("apikey"), "sb_publishable_test_only");
    assert.equal((await authResponse("https://auth-test.example.test/auth/v1/user", options).json()).id, testUser.id);
    assert.equal(url.pathname,"/rest/v1/rpc/match_chunks");
    assert.equal(body.match_count,3);
    assert.equal(body.query_embedding.length,1536);
    assert.equal(url.searchParams.get("similarity"),"not.is.null");
    if(fail)return Response.json({message:"secret error details"},{status:500});
    return Response.json(empty?[]:[{title:"Regulamin",content:"Zasady.",similarity:0.5},{title:"Cennik",content:"Plan kosztuje 490 zł.",similarity:0.9},{title:"Oferta",content:"Plan Start.",similarity:0.7}]);
  });
  const budget=createTaskBudget();
  const request=new Request("http://localhost/api/agent",{headers:{cookie:`sb-auth-test-auth-token=${issueSession()}`}});
  const invoke=(req=request)=>createSearchKnowledgeTool(req,budget).execute({question:"Ile kosztuje plan?"});
  try {
    assert.equal((await POST(new Request("http://localhost/api/agent",{method:"POST",body:"bad"}))).status,401);
    assert.equal((await invoke(new Request("http://localhost"))).ok,false);
    assert.equal(calls.length,0);
    const result=await invoke();
    assert.equal(result.ok,true);
    assert.deepEqual(result.fragments.map(f=>f.title),["Cennik","Oferta","Regulamin"]);
    assert.equal(calls.length,2);
    empty=true; assert.deepEqual((await invoke()).fragments,[]);
    empty=false;fail=true;
    const failure=await invoke(); assert.equal(failure.ok,false);assert.ok(!failure.message.includes("secret"));
    fail=false;dimension=2;calls.length=0;
    assert.equal((await invoke()).ok,false);assert.equal(calls.length,1);
  } finally {budget.dispose();globalThis.fetch=original;}
});

test("wyszukiwanie przekazuje sesję właściwego konta do RPC także przy równoległych zadaniach", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_EMBEDDING_MODEL = "openai/text-embedding-3-small";
  const original = globalThis.fetch;
  const budgets = [];
  const users = [testUser, otherUser];
  const seen = [];
  globalThis.fetch = mockAuth(async (input, options = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const body = JSON.parse(options.body);
    if (url.hostname === "openrouter.ai") return Response.json({ object: "list", model: body.model, data: [{ object: "embedding", index: 0, embedding: Array(1536).fill(0.1) }], usage: { prompt_tokens: 5, total_tokens: 5 } });
    assert.equal(url.hostname, "auth-test.example.test");
    assert.equal(url.pathname, "/rest/v1/rpc/match_chunks");
    assert.equal(new Headers(options.headers).get("apikey"), "sb_publishable_test_only");
    const verified = authResponse("https://auth-test.example.test/auth/v1/user", options);
    assert.equal(verified.status, 200);
    const user = await verified.json();
    seen.push(user.id);
    assert.deepEqual(Object.keys(body).sort(), ["match_count", "query_embedding"]);
    return Response.json([{ title: "Regulamin", content: `Dokument ${user.id}`, similarity: 0.9 }]);
  });
  try {
    const results = await Promise.all(users.map(async (user, index) => {
      const request = new Request("http://localhost/api/agent", { headers: { cookie: `${cookieName}=${issueSession(undefined, user)}` } });
      const budget = createTaskBudget(); budgets.push(budget);
      return index === 0
        ? createSearchKnowledgeTool(request, budget).execute({ question: "Regulamin" })
        : searchKnowledge(request, "Regulamin", budget, "email-test");
    }));
    assert.deepEqual(results.map(result => result.ok), [true, true]);
    assert.deepEqual(results.map(result => result.fragments.map(fragment => fragment.content)), users.map(user => [`Dokument ${user.id}`]));
    assert.deepEqual(seen.toSorted(), users.map(user => user.id).toSorted());
  } finally { globalThis.fetch = original; budgets.forEach(budget => budget.dispose()); }
});

test("instrukcja wymaga źródeł i zakazuje uzupełniania faktów o firmie",()=>{
  const prompt=systemPrompt();
  assert.match(prompt,/przy KAŻDYM|Przy KAŻDYM/);
  assert.match(prompt,/Nie mam tej informacji w bazie wiedzy/);
  assert.match(prompt,/📎 Źródło/);
  assert.match(prompt,/Nie używaj webSearch do pytań o firmę/);
  assert.match(prompt,/Fragment na podobny temat to jeszcze nie odpowiedź/);
  assert.ok(!prompt.includes("BLIK, Przelewy24"));
});

test("ogólne pytanie o cenę wymaga podania znalezionych modeli, wariantów i źródeł",()=>{
 const prompt=systemPrompt();
 assert.match(prompt,/Jaka jest cena sofy/);
 assert.match(prompt,/wymień znalezione modele oraz ceny i warianty/);
 assert.match(prompt,/nie ograniczaj odpowiedzi do prośby o model/);
 assert.match(prompt,/nie przedstawiaj ceny narożnika jako ceny sofy/);
 assert.match(prompt,/Nie dopisuj modeli, konfiguracji ani kwot/);
});
