import { connection } from "next/server";
import { publicOrigin } from "@/lib/http";
import { readDb } from "@/lib/store";

// Served at /widget.js. Paste <script src=".../widget.js" async></script> on any site.
export async function GET(req: Request) {
  await connection();
  const origin = publicOrigin(req);
  const color = readDb().settings.widgetColor;
  const js = `(function(){
  if (window.__dmAiChat) return; window.__dmAiChat = true;
  var ORIGIN = ${JSON.stringify(origin)}, COLOR = ${JSON.stringify(color)};
  var key = "dmaichat_visitor", v;
  try { v = localStorage.getItem(key); } catch (e) {}
  if (!v) { v = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); try { localStorage.setItem(key, v); } catch (e) {} }
  var open = false;
  var frame = document.createElement("iframe");
  frame.src = ORIGIN + "/w?v=" + v;
  frame.title = "Chat with us";
  frame.style.cssText = "position:fixed;bottom:92px;right:20px;width:min(380px,calc(100vw - 40px));height:min(560px,calc(100vh - 120px));border:0;border-radius:20px;box-shadow:0 20px 60px rgba(0,0,0,.18);z-index:2147483646;display:none;background:#fff";
  var btn = document.createElement("button");
  btn.setAttribute("aria-label", "Open chat");
  btn.style.cssText = "position:fixed;bottom:20px;right:20px;width:60px;height:60px;border-radius:30px;border:0;cursor:pointer;z-index:2147483647;box-shadow:0 8px 24px rgba(0,0,0,.2);background:" + COLOR + ";display:grid;place-items:center";
  var chat = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>';
  var close = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  btn.innerHTML = chat;
  btn.onclick = function(){ open = !open; frame.style.display = open ? "block" : "none"; btn.innerHTML = open ? close : chat; btn.setAttribute("aria-label", open ? "Close chat" : "Open chat"); };
  document.body.appendChild(frame); document.body.appendChild(btn);
})();`;
  return new Response(js, {
    headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" },
  });
}
