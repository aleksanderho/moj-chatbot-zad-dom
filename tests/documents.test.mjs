import { mockAuth } from "./auth-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { GET, POST, DELETE } from "../app/api/documents/route.ts";
import { splitDocument } from "../lib/document-chunks.ts";
import { authResponse, cookieName, issueSession, otherUser, testUser } from "./auth-fixtures.mjs";

test("podział zachowuje akapity i granice zdań", () => {
  assert.deepEqual(splitDocument(" Jeden.\r\n\r\nDwa.\n \nTrzy. "),["Jeden.","Dwa.","Trzy."]);
  const text="To jest zdanie o cenie pakietu. ".repeat(40).trim();
  const chunks=splitDocument(text);
  assert.ok(chunks.every(c=>c.length<=800 && c.endsWith(".")));
  assert.equal(chunks.join(" "),text);
});

test("sesja, lista, potwierdzenie, jeden embedMany, etapy i atomowy zapis", async () => {

  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-secret";
  process.env.OPENROUTER_API_KEY="test-key";
  process.env.OPENROUTER_EMBEDDING_MODEL="openai/text-embedding-3-small";
  const old={id:10,title:"Cennik",created_at:"2026-11-22T10:00:00+00:00",chunks:[{count:2}]};
  const original=globalThis.fetch;
  let calls=[], failModel=false, failSave=false, conflict=false, missing=false;
  globalThis.fetch=mockAuth(async (input,options={})=>{
    const url=new URL(typeof input==="string"?input:input.url??String(input));
    const body=options.body?JSON.parse(options.body):null;
    calls.push({url,body,method:options.method});
    if(url.hostname!=="auth-test.example.test") {
      assert.equal(body.model,process.env.OPENROUTER_EMBEDDING_MODEL);
      if(failModel) return Response.json({error:{message:"failed"}},{status:503});
      return Response.json({object:"list",model:body.model,data:body.input.map((_,index)=>({object:"embedding",index,embedding:Array(1536).fill(index+1)})),usage:{prompt_tokens:10,total_tokens:10}});
    }
    assert.equal(new Headers(options.headers).get("apikey"), "sb_publishable_test_only");
    const verified = authResponse("https://auth-test.example.test/auth/v1/user", options);
    assert.equal(verified.status, 200);
    assert.equal((await verified.json()).id, testUser.id);
    if(url.pathname.endsWith("/documents")) return Response.json(url.searchParams.has("id")?[]:[old]);
    if(url.pathname.endsWith("/chunks")) {
      return Response.json(url.searchParams.has("id")?[]:[{id:11,document_id:10,content:"Stara wersja."},{id:12,document_id:20,content:"Zaległy fragment."}]);
    }
    if(url.pathname.endsWith("/save_knowledge_document")) {
      if(failSave) return Response.json({code:missing?"PGRST202":"P0001",message:conflict?"knowledge_version_conflict":"save failed"},{status:400});
      return Response.json({documentId:30,title:body.p_title,chunks:body.p_chunks.length});
    }
    if(url.pathname.endsWith("/delete_knowledge_document")) return Response.json(true);
    throw new Error("Unexpected request");
  });
  const request=(method,body,session=true,stream=false)=>new Request("http://localhost/api/documents",{method,headers:{...(session?{cookie:`sb-auth-test-auth-token=${issueSession()}`} : {}),...(stream?{accept:"application/x-ndjson"}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const input={title:"Cennik",text:"Pierwszy.\n\nDrugi.",expected:[{id:old.id,created_at:old.created_at}]};
  try {
    for(const [method,handler] of [["GET",GET],["POST",POST],["DELETE",DELETE]]) assert.equal((await handler(request(method,undefined,false))).status,401);
    assert.equal(calls.length,0);
    assert.equal((await POST(request("POST",{title:"",text:" "}))).status,400);
    assert.equal(calls.length,0);
    const listing=await (await GET(request("GET"))).json();
    assert.equal(listing.documents[0].chunks,2);
    calls=[];
    const refusal=await POST(request("POST",{title:"Cennik",text:"Nowy."}));
    assert.equal(refusal.status,409);
    assert.equal((await refusal.json()).documents[0].id,10);
    assert.ok(calls.every(c=>c.method==="GET"));
    calls=[];
    const response=await POST(request("POST",input,true,true));
    const events=(await response.text()).trim().split("\n").map(JSON.parse);
    assert.deepEqual(events.filter(e=>e.type==="progress").map(e=>e.stage),["split","embedding","save"]);
    assert.equal(events.at(-1).type,"complete");
    const model=calls.filter(c=>c.url.hostname!=="auth-test.example.test");
    assert.equal(model.length,1);
    assert.deepEqual(model[0].body.input,["Pierwszy.","Drugi.","Zaległy fragment."]);
    const save=calls.find(c=>c.url.pathname.endsWith("/save_knowledge_document")).body;
    assert.deepEqual(save.p_expected,input.expected);
    assert.equal(save.p_chunks[1].embedding[0],2);
    assert.equal(save.p_pending[0].id,12);
    assert.equal(save.p_pending[0].embedding[0],3);
    assert.ok(!calls.some(c=>["PATCH","DELETE"].includes(c.method)));
    calls=[];failModel=true;
    const failure=(await (await POST(request("POST",input,true,true))).text()).trim().split("\n").map(JSON.parse);
    assert.equal(failure.at(-1).stage,"embedding");
    assert.equal(failure.at(-1).type,"error");
    assert.ok(!calls.some(c=>c.url.pathname.includes("/rpc/")));
    failModel=false;failSave=true;
    assert.equal((await POST(request("POST",input))).status,503);
    conflict=true;
    assert.equal((await POST(request("POST",input))).status,409);
    conflict=false;missing=true;
    assert.match((await (await POST(request("POST",input))).json()).error,/migrację/);
    calls=[];
    assert.equal((await DELETE(request("DELETE",input.expected[0]))).status,200);
    assert.equal(calls[0].body.p_id,10);
    assert.equal(calls[0].body.p_created_at,old.created_at);
  } finally {globalThis.fetch=original;}
});

test("dokumenty: równoległe sesje, własne fragmenty i odmowa zastąpienia/usunięcia cudzej wersji", async () => {
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-secret";
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_EMBEDDING_MODEL = "openai/text-embedding-3-small";
  const original = globalThis.fetch;
  const users = [testUser, otherUser];
  const documents = users.map((user, index) => ({ id: index + 10, title: "Regulamin", created_at: "2026-12-06T10:00:00Z", user_id: user.id, chunks: [{ count: 1 }] }));
  const writes = [];
  const embeddingInputs = [];
  globalThis.fetch = mockAuth(async (input, options = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const body = options.body ? JSON.parse(options.body) : null;
    if (url.hostname === "openrouter.ai") {
      assert.ok(url.pathname.endsWith("/embeddings"));
      embeddingInputs.push(body.input);
      return Response.json({ object: "list", model: body.model, data: body.input.map((_, index) => ({ object: "embedding", index, embedding: Array(1536).fill(0.1) })), usage: { prompt_tokens: 10, total_tokens: 10 } });
    }
    assert.equal(url.hostname, "auth-test.example.test");
    assert.equal(new Headers(options.headers).get("apikey"), "sb_publishable_test_only");
    const verified = authResponse("https://auth-test.example.test/auth/v1/user", options);
    assert.equal(verified.status, 200, "każde zapytanie do bazy wymaga tokenu użytkownika");
    const user = await verified.json();
    const own = documents.filter(row => row.user_id === user.id);
    if (url.pathname.endsWith("/documents")) return Response.json(url.searchParams.has("id") ? [] : own);
    if (url.pathname.endsWith("/chunks")) return Response.json(url.searchParams.has("id") ? [] : [{ id: own[0].id + 100, document_id: own[0].id + 200, content: `Zaległy fragment ${user.id}` }]);
    if (url.pathname.endsWith("/save_knowledge_document")) {
      assert.deepEqual(Object.keys(body).sort(), ["p_chunks", "p_expected", "p_pending", "p_title"]);
      assert.ok(body.p_chunks.every(chunk => !Object.hasOwn(chunk, "user_id")));
      assert.equal(body.p_expected[0].id, own[0].id);
      assert.deepEqual(body.p_pending.map(chunk => chunk.content), [`Zaległy fragment ${user.id}`]);
      writes.push({ kind: "save", userId: user.id });
      return Response.json({ documentId: own[0].id + 1000, title: body.p_title, chunks: body.p_chunks.length });
    }
    if (url.pathname.endsWith("/delete_knowledge_document")) {
      if (!own.some(row => row.id === body.p_id && row.created_at === body.p_created_at)) return Response.json({ code: "P0001", message: "knowledge_version_conflict" }, { status: 400 });
      writes.push({ kind: "delete", userId: user.id });
      return Response.json(true);
    }
    throw new Error("Nieoczekiwane żądanie testowe");
  });
  const request = (user, method = "GET", body, stream = false) => new Request("http://localhost/api/documents", {
    method, headers: { cookie: `${cookieName}=${issueSession(undefined, user)}`, ...(stream ? { accept: "application/x-ndjson" } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const version = index => ({ id: documents[index].id, created_at: documents[index].created_at });
  try {
    const lists = await Promise.all(users.map(async user => {
      const response = await GET(request(user));
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /private.*no-store/);
      return response.json();
    }));
    assert.deepEqual(lists.map(result => result.documents.map(row => row.id)), [[10], [11]]);
    const forged = await POST(request(otherUser, "POST", { title: "Regulamin", text: "Podmiana", expected: [version(0)] }));
    assert.equal(forged.status, 409);
    assert.deepEqual((await forged.json()).documents.map(row => row.id), [11]);
    assert.equal(embeddingInputs.length, 0, "cudza wersja musi być odrzucona przed modelem");
    const suppliedOwner = await POST(request(otherUser, "POST", { title: "Regulamin", text: "Podmiana", user_id: testUser.id }));
    assert.equal(suppliedOwner.status, 400);
    await Promise.all(users.map(async (user, index) => {
      const response = await POST(request(user, "POST", { title: "Regulamin", text: `Treść ${user.id}`, expected: [version(index)] }, index === 1));
      assert.equal(response.status, index === 1 ? 200 : 201);
      const result = index === 1 ? (await response.text()).trim().split("\n").map(JSON.parse).at(-1) : await response.json();
      assert.equal(result.documentId, documents[index].id + 1000);
    }));
    for (const user of users) assert.ok(embeddingInputs.some(values => JSON.stringify(values) === JSON.stringify([`Treść ${user.id}`, `Zaległy fragment ${user.id}`])));
    assert.equal((await DELETE(request(otherUser, "DELETE", version(0)))).status, 409);
    assert.equal(writes.filter(write => write.kind === "delete").length, 0);
    await Promise.all(users.map(async (user, index) => assert.equal((await DELETE(request(user, "DELETE", version(index)))).status, 200)));
    for (const user of users) assert.deepEqual(writes.filter(write => write.userId === user.id).map(write => write.kind), ["save", "delete"]);
  } finally { globalThis.fetch = original; }
});
