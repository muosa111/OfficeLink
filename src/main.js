import Ably from "ably";
import "./style.css";

const app = document.querySelector("#app");
const state = { client: null, channel: null, name: "", alerts: [], unread: 0, soundOn: true };
const names = new Set();

app.innerHTML = `
  <main class="shell">
    <header class="topbar">
      <div class="brand"><span class="brand-mark">OL</span><div><strong>OfficeLink</strong><small>تنبيهات وتواصل المكاتب</small></div></div>
      <div class="top-actions"><span id="connection" class="connection offline"><i></i> غير متصل</span><button id="inbox" class="inbox" aria-label="الرسائل">✉<b id="badge" hidden>0</b></button></div>
    </header>
    <section id="login" class="login-card">
      <div class="eyebrow">أهلًا بك</div><h1>اختر اسمك للبدء</h1>
      <p>ستظهر التنبيهات الواردة في صندوق الرسائل مع صوت تنبيه.</p>
      <label for="employee">اسم الموظف</label>
      <input id="employee" maxlength="40" autocomplete="name" placeholder="اكتب اسمك" />
      <button id="start" class="primary wide">دخول إلى الموقع <span>←</span></button>
    </section>
    <section id="desk" class="desk" hidden>
      <p id="setup-note" class="setup-note" hidden>الاتصال اللحظي غير جاهز. أضف مفتاح Ably إلى إعدادات Netlify ثم أعد النشر.</p>
      <div class="welcome"><div><div class="eyebrow">لوحة التنبيهات</div><h1>مرحبًا، <span id="my-name"></span></h1><p>أرسل تنبيهًا سريعًا أو اكتب ملاحظة لزميلك.</p></div><button id="notify-permission" class="secondary">تفعيل إشعارات الشاشة</button></div>
      <div class="grid">
        <section class="card compose"><div class="card-title"><span class="icon">↗</span><div><h2>إرسال تنبيه</h2><p>اختر المستلم ونوع التنبيه</p></div></div>
          <label for="recipient">إلى</label><select id="recipient"><option value="all">جميع الموظفين</option></select>
          <div class="quick-label">تنبيه سريع</div><button id="ring" class="ring-button"><span class="phone-icon">☎</span><span><strong>يرجى رفع سماعة الهاتف</strong><small>يرسل تنبيهًا صوتيًا للطرف الآخر</small></span><span class="chevron">←</span></button>
          <label for="note">ملاحظة</label><textarea id="note" rows="3" maxlength="240" placeholder="اكتب ملاحظتك هنا..."></textarea>
          <button id="send-note" class="primary wide">إرسال الملاحظة <span>←</span></button>
          <p id="send-status" class="status" aria-live="polite"></p>
        </section>
        <section class="card inbox-card"><div class="card-title"><span class="icon mail-icon">✉</span><div><h2>الرسائل الواردة</h2><p>التنبيهات التي وصلتك</p></div><button id="sound-toggle" class="sound-toggle" title="تشغيل أو كتم الصوت">♫</button></div>
          <div id="empty" class="empty"><span>✉</span><strong>لا توجد رسائل بعد</strong><small>ستظهر التنبيهات هنا فور وصولها</small></div><div id="messages" class="messages"></div>
        </section>
      </div>
      <button id="logout" class="logout">تغيير الموظف</button>
    </section>
  </main>
  <div id="toast" class="toast" role="status"></div>`;

const $ = (s) => document.querySelector(s);
function refreshRecipients() {
  const select=$("#recipient"); const selected=select.value || "all";
  select.innerHTML=`<option value="all">جميع الموظفين</option>${[...names].filter(n=>n!==state.name).sort((a,b)=>a.localeCompare(b,"ar")).map(n=>`<option>${n.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")}</option>`).join("")}`;
  select.value=[...select.options].some(o=>o.value===selected)?selected:"all";
}
function setConnected(connected) { const el = $("#connection"); el.className = `connection ${connected ? "online" : "offline"}`; el.innerHTML = `<i></i> ${connected ? "متصل" : "غير متصل"}`; }
function chirp() {
  if (!state.soundOn) return;
  try { const Ctx = window.AudioContext || window.webkitAudioContext; const ctx = new Ctx(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); osc.type="sine"; osc.frequency.value=740; gain.gain.setValueAtTime(.001,ctx.currentTime); gain.gain.exponentialRampToValueAtTime(.15,ctx.currentTime+.03); gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.35); osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime+.36); osc.onended=()=>ctx.close(); } catch {}
}
function toast(text) { const el=$("#toast"); el.textContent=text; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),3200); }
function addAlert(data) {
  if (data.to !== "all" && data.to !== state.name) return;
  state.alerts.unshift(data); state.unread++;
  $("#badge").hidden=false; $("#badge").textContent=state.unread > 99 ? "99+" : state.unread;
  $("#empty").hidden=true;
  const item=document.createElement("article"); item.className=`message ${data.kind === "ring" ? "urgent" : ""}`;
  const time=new Date(data.at).toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"});
  const title=data.kind === "ring" ? "يرجى رفع سماعة الهاتف" : "ملاحظة جديدة";
  item.innerHTML=`<div class="message-head"><strong>${title}</strong><time>${time}</time></div><p></p><small></small>`;
  item.querySelector("p").textContent=data.text || ""; item.querySelector("small").textContent=`من: ${data.from}`;
  $("#messages").prepend(item); chirp(); toast(`${title} — من ${data.from}`);
  if ("Notification" in window && Notification.permission === "granted") new Notification(title,{body:`من ${data.from}${data.text ? `: ${data.text}` : ""}`,tag:`alert-${data.id}`});
}
async function enter() {
  const name=$("#employee").value.trim().slice(0,40); if(!name) { $("#employee").focus(); return; }
  state.name=name; $("#my-name").textContent=name; $("#login").hidden=true; $("#desk").hidden=false;
  names.add(name); refreshRecipients();
  $("#setup-note").hidden=true;
  try {
    state.client=new Ably.Realtime({authUrl:`/api/ably-token?name=${encodeURIComponent(name)}`});
    state.client.connection.on("connected",()=>setConnected(true));
    state.client.connection.on("disconnected",()=>setConnected(false));
    state.client.connection.on("failed",()=>{setConnected(false);toast("تعذر الاتصال بخدمة التنبيهات");});
    state.channel=state.client.channels.get("office-alerts");
    await state.channel.subscribe("office-alert", message=>addAlert(message.data));
    await state.channel.presence.subscribe("enter", member=>{if(member.data?.name){names.add(member.data.name);refreshRecipients();}});
    await state.channel.presence.subscribe("leave", member=>{if(member.data?.name){names.delete(member.data.name);refreshRecipients();}});
    const members=await state.channel.presence.get();
    for(const member of members) if(member.data?.name) names.add(member.data.name);
    refreshRecipients();
    await state.channel.presence.enter({name});
  } catch { setConnected(false); $("#setup-note").hidden=false; toast("تعذر الاتصال. راجع إعدادات Netlify."); }
}
async function send(kind,text="") {
  if(!state.channel) { toast("الاتصال غير جاهز. أضف مفتاح Ably في Netlify أولًا."); return; }
  const data={id:crypto.randomUUID(),kind,text,from:state.name,to:$("#recipient").value,at:Date.now()};
  try { await state.channel.publish("office-alert",data); $("#send-status").textContent="تم إرسال التنبيه"; setTimeout(()=>$("#send-status").textContent="",2500); if(kind==="note") $("#note").value=""; }
  catch { toast("لم يُرسل التنبيه. تحقق من الاتصال."); }
}
$("#start").addEventListener("click",enter);
$("#employee").addEventListener("keydown",e=>{if(e.key==="Enter") enter();});
$("#ring").addEventListener("click",()=>send("ring"));
$("#send-note").addEventListener("click",()=>{const text=$("#note").value.trim(); if(!text){$("#note").focus();return;} send("note",text);});
$("#inbox").addEventListener("click",()=>{state.unread=0;$("#badge").hidden=true;$("#messages").scrollIntoView({behavior:"smooth",block:"center"});});
$("#sound-toggle").addEventListener("click",e=>{state.soundOn=!state.soundOn;e.currentTarget.textContent=state.soundOn?"♫":"♩";e.currentTarget.classList.toggle("muted",!state.soundOn);});
$("#notify-permission").addEventListener("click",async()=>{if(!("Notification" in window)){toast("هذا المتصفح لا يدعم إشعارات الشاشة");return;}const result=await Notification.requestPermission();toast(result==="granted"?"تم تفعيل إشعارات الشاشة":"لم يتم تفعيل الإشعارات");});
$("#logout").addEventListener("click",()=>{state.channel?.presence.leave().catch(()=>{});state.client?.close();state.client=null;state.channel=null;state.name="";names.clear();$("#desk").hidden=true;$("#login").hidden=false;setConnected(false);});
