import {
  CAPTURE_MAX_CHARS,
  CAPTURE_TITLE_MAX,
  CAPTURE_URL_MAX,
  FRAGMENT_TEXT_MAX,
  PAGE_MESSAGE,
  READY_MESSAGE,
} from "./payload";

/** A selection at least this long is sent instead of the whole page. */
const SELECTION_MIN = 200;
/** No `ready` from the capture page after this: offer the other way. */
const FALLBACK_MS = 8000;

/**
 * The bookmark's program, written as text so a build cannot rewrite it or add helpers it would not
 * carry. It runs on a stranger's page: it only reads that page, and posts only to the app's window
 * and origin.
 *
 * If the site cuts the link between the two windows (COOP) or blocks the new window, a button
 * appears on the page; its click opens capture with the text after `#`, which never reaches a server.
 */
export function bookmarkletSource(appOrigin: string): string {
  return `(function(){
var app=${JSON.stringify(appOrigin)};
function cut(s,n){s=String(s).slice(0,n);return s.toWellFormed?s.toWellFormed():s.replace(/[\\uD800-\\uDFFF]/g,"")}
var picked=String(window.getSelection()||"").trim();
var all=picked.length>=${String(SELECTION_MIN)}?picked:String(document.body&&document.body.innerText||"").trim();
if(!all){window.alert("There is no text on this page to send.");return}
var url=cut(location.href,${String(CAPTURE_URL_MAX)}),title=cut(document.title||"",${String(CAPTURE_TITLE_MAX)});
var page={url:url,title:title,text:cut(all,${String(CAPTURE_MAX_CHARS)})};
var link=app+"/capture#c="+encodeURIComponent(JSON.stringify({url:url,title:title,text:cut(picked||all,${String(FRAGMENT_TEXT_MAX)})}));
var heard=false,button=null;
var win=window.open(app+"/capture","_blank");
function clear(){if(button){button.remove();button=null}}
function offer(){
if(heard||button)return;
button=document.createElement("button");button.type="button";button.textContent="Send this page another way";
var s=button.style;s.position="fixed";s.right="16px";s.bottom="16px";s.zIndex="2147483647";s.padding="12px 16px";s.background="#fff";s.color="#000";s.border="2px solid #000";s.borderRadius="8px";s.font="14px sans-serif";s.cursor="pointer";
button.addEventListener("click",function(){window.open(link,"_blank","noopener");clear()});
document.body.appendChild(button)
}
window.addEventListener("message",function(e){
if(!win||e.source!==win||e.origin!==app||!e.data||e.data.type!=="${READY_MESSAGE}")return;
heard=true;clear();
win.postMessage({type:"${PAGE_MESSAGE}",payload:page},app)
});
if(!win){offer();return}
window.setTimeout(offer,${String(FALLBACK_MS)})
})()`;
}

export const bookmarkletHref = (appOrigin: string) =>
  `javascript:${encodeURIComponent(bookmarkletSource(appOrigin))}`;
