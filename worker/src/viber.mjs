/** Viber Channels Post API: https://developers.viber.com/docs/tools/channels-post-api/ */
export function viberApi(token){
  if(!token) return null;
  return async function(method, body){
    var r = await fetch("https://chatapi.viber.com/pa/" + method, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({ auth_token: token }, body || {}))
    });
    return r.json();
  };
}
/** Відповідь із status != 0 — помилка, навіть коли HTTP 200. */
export async function viberCall(api, method, body){
  var j = await api(method, body);
  if(!j || j.status !== 0) throw new Error(method + ": " + (j ? j.status + " " + j.status_message : "порожня відповідь"));
  return j;
}
export async function superAdmin(api){
  var info = await viberCall(api, "get_account_info");
  var boss = (info.members || []).find(function(m){ return m.role === "superadmin"; });
  if(!boss) throw new Error("get_account_info: немає superadmin");
  return boss.id;
}
export async function sendViberPicture(api, media, text){
  var from = await superAdmin(api);
  await viberCall(api, "post", { from: from, type: "picture", media: media, text: String(text).slice(0, 768) });
}
export async function shortId(bytes){
  var hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.slice(0, 4), function(b){ return b.toString(16).padStart(2, "0"); }).join("");
}
