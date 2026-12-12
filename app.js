(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const CONFIG = window.CAMPUSCONNECT_CONFIG;
  const KEYS = ["notices", "events", "lost", "materials", "complaints"];
  const STATUS = ["Submitted", "In review", "Resolved"];
  const today = () => new Date().toISOString().slice(0, 10);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const esc = (s = "") => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const pretty = d => { const x = new Date((d || "") + "T00:00:00"); return d && !isNaN(x) ? x.toLocaleDateString("en-IN", {day:"numeric", month:"short", year:"numeric"}) : ""; };
  const safeUrl = u => { try { return ["http:", "https:"].includes(new URL(u).protocol); } catch { return false; } };
  const empty = m => `<div class="empty">${m}</div>`;
  let client, session, profileName = "", userRole = "student", theme = localStorage.getItem("cc_theme") || "light";
  const data = Object.fromEntries(KEYS.map(k => [k, []]));
  let rsvps = new Set(JSON.parse(localStorage.getItem("cc_rsvps") || "[]"));
  let signupMode = false;

  function toast(message) { const t = $("toast"); t.textContent = message; t.style.display = "block"; clearTimeout(toast.timer); toast.timer = setTimeout(() => t.style.display = "none", 3000); }
  function authMessage(message, error = false) { const el = $("authMessage"); el.textContent = message; el.classList.toggle("error", error); }
  function showAuth() { $("authScreen").classList.remove("hidden"); $("appShell").classList.add("hidden"); }
  function showApp() { $("authScreen").classList.add("hidden"); $("appShell").classList.remove("hidden"); }
  function authMode() {
    $("authHeading").textContent = signupMode ? "Create your account" : "Welcome back";
    $("authSubmit").textContent = signupMode ? "Create account" : "Sign in";
    $("authToggle").textContent = signupMode ? "Already registered? Sign in" : "New here? Create an account";
    $("nameField").classList.toggle("hidden", !signupMode);
    $("authPassword").autocomplete = signupMode ? "new-password" : "current-password";
    authMessage("");
  }
  $("authToggle").addEventListener("click", () => { signupMode = !signupMode; authMode(); });
  $("authForm").addEventListener("submit", async e => {
    e.preventDefault();
    const email = $("authEmail").value.trim(), password = $("authPassword").value;
    const button = $("authSubmit"); button.disabled = true;
    try {
      if (signupMode) {
        const name = $("authName").value.trim();
        if (!name) throw new Error("Please enter your name.");
        const { data: result, error } = await client.auth.signUp({ email, password, options: { data: { full_name: name } } });
        if (error) throw error;
        if (!result.session) { authMessage("Account created. Check your email to confirm, then sign in."); signupMode = false; authMode(); }
        else { session = result.session; await enterApp(); }
      } else {
        const { data: result, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        session = result.session; await enterApp();
      }
    } catch (error) { authMessage(error.message || "Authentication failed.", true); }
    finally { button.disabled = false; }
  });
  $("signOutBtn").addEventListener("click", async () => { const { error } = await client.auth.signOut(); if (error) return toast(error.message); session = null; showAuth(); });

  async function loadProfile() {
    const { data: profile, error } = await client.from("profiles").select("role").eq("id", session.user.id).single();
    if (error) throw error;
    userRole = profile.role || "student";
  }
  const isAdmin = () => userRole === "admin";
  async function loadData() {
    const { data: rows, error } = await client.from("campus_items").select("kind,id,owner_id,payload,created_at");
    if (error) throw error;
    KEYS.forEach(k => data[k] = []);
    (rows || []).forEach(row => {
      if (!KEYS.includes(row.kind)) return;
      data[row.kind].push({ ...row.payload, id: row.id, owner_id: row.owner_id, mine: row.owner_id === session.user.id, date: row.payload.date || row.created_at?.slice(0,10) || today() });
    });
    KEYS.forEach(k => data[k].sort((a,b) => (b.date || "").localeCompare(a.date || "")));
  }
  async function enterApp() {
    showApp();
    profileName = session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "Student";
    try { await loadProfile(); }
    catch (error) { toast("Could not load your account role: " + error.message); return; }
    $("studentName").textContent = profileName; $("avatar").textContent = profileName[0].toUpperCase();
    $("roleLabel").textContent = `${userRole === "admin" ? "Administrator" : "Student"} · ${session.user.email || "Signed in"}`;
    document.querySelectorAll("[data-admin-only]").forEach(el => el.classList.toggle("hidden", !isAdmin()));
    document.querySelectorAll("[data-student-only]").forEach(el => el.classList.toggle("hidden", isAdmin()));
    $("setName").value = profileName; $("setTheme").value = theme; document.documentElement.dataset.theme = theme;
    try { await loadData(); renderAll(); }
    catch (error) { toast("Could not load database: " + error.message); }
    $("today").textContent = new Date().toLocaleDateString("en-IN", {weekday:"short", day:"numeric", month:"short", year:"numeric"});
    const start = location.hash.slice(1); showPage(titles[start] ? start : "dashboard");
  }
  async function saveItem(kind, payload) {
    if (!isAdmin() && !["lost", "materials", "complaints"].includes(kind)) throw new Error("Only administrators can publish notices and events.");
    const row = { kind, id: uid(), owner_id: session.user.id, payload: { ...payload } };
    const { error } = await client.from("campus_items").insert(row);
    if (error) throw error;
    await loadData(); renderAll();
  }
  async function deleteItem(kind, itemId) {
    let query = client.from("campus_items").delete().eq("kind", kind).eq("id", itemId);
    if (!isAdmin()) query = query.eq("owner_id", session.user.id);
    const { error } = await query;
    if (error) throw error;
    await loadData(); renderAll();
  }
  async function updateItem(kind, itemId, changes) {
    const item = data[kind].find(x => x.id === itemId);
    if (!item || (!item.mine && !isAdmin())) throw new Error("You do not have permission to update this post.");
    if (!isAdmin() && !["lost", "materials"].includes(kind)) throw new Error("Only administrators can update this item.");
    const payload = { ...item }; delete payload.id; delete payload.owner_id; delete payload.mine;
    let query = client.from("campus_items").update({ payload: { ...payload, ...changes } }).eq("kind", kind).eq("id", itemId);
    if (!isAdmin()) query = query.eq("owner_id", session.user.id);
    const { error } = await query;
    if (error) throw error;
    await loadData(); renderAll();
  }
  const can = x => x.mine;
  const canDelete = (kind, x) => isAdmin() || (x.mine && ["lost", "materials", "complaints"].includes(kind));
  const delBtn = (col, x) => canDelete(col, x) ? `<button class="danger sm" data-act="del" data-col="${col}" data-id="${esc(x.id)}">Delete</button>` : "";
  const titles = {dashboard:["Welcome to CampusConnect 👋","Your college, connected in one place."],notices:["College Notices","Stay updated with campus announcements."],lost:["Lost & Found","Help reunite people with their belongings."],events:["College Events","Discover what's happening on campus."],materials:["Study Materials","Useful resources shared by students."],complaints:["Complaint Portal","Make your campus experience better."],settings:["Settings","Manage your profile and theme."]};
  function showPage(id) { if (!titles[id]) return; document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === id)); document.querySelectorAll("nav button").forEach(b => b.classList.toggle("active", b.dataset.page === id)); $("pageTitle").textContent = id === "dashboard" ? `Welcome, ${profileName} 👋` : titles[id][0]; $("pageSubtitle").textContent = titles[id][1]; if (location.hash !== "#" + id) history.replaceState(null, "", "#" + id); window.scrollTo(0,0); renderAll(); }
  function renderNotices() { const q = $("noticeSearch").value.toLowerCase(); const a = data.notices.filter(n => `${n.title} ${n.body} ${n.category}`.toLowerCase().includes(q)); $("noticeList").innerHTML = a.length ? a.map(n => `<article class="item"><span class="tag">${esc(n.category)}</span><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><div class="item-foot"><span class="muted">${pretty(n.date)}</span><div class="acts">${delBtn("notices",n)}</div></div></article>`).join("") : empty("No notices found."); }
  function renderEvents() { const a = [...data.events].sort((x,y) => (x.date || "").localeCompare(y.date || "")); $("eventList").innerHTML = a.length ? a.map(e => { const past = e.date < today(), going = rsvps.has(e.id); return `<article class="item ${past ? "past" : ""}"><h3>${esc(e.title)} ${past ? '<span class="tag">Past</span>' : ""}</h3><p>${esc(e.description || "")}</p><div class="item-foot"><span class="muted">📍 ${esc(e.place)} · ${pretty(e.date)}</span><div class="acts">${past ? "" : `<button class="${going ? "primary" : "secondary"} sm" data-act="rsvp" data-id="${esc(e.id)}">${going ? "✓ Interested" : "I'm interested"}</button>`}${delBtn("events",e)}</div></div></article>`; }).join("") : empty("No events posted yet."); }
  function renderLost() { const q = $("lostSearch").value.toLowerCase(), f = $("lostFilter").value; const a = data.lost.filter(x => (f === "all" || (f === "open" ? !x.resolved : x.type === f)) && `${x.item} ${x.place} ${x.description}`.toLowerCase().includes(q)); $("lostList").innerHTML = a.length ? a.map(x => `<article class="item ${x.resolved ? "done" : ""}"><span class="tag">${esc(x.type)}</span>${x.resolved ? '<span class="tag ok">Resolved</span>' : ""}<h3>${esc(x.item)}</h3><p>${esc(x.description || "")}</p><div class="item-foot"><span class="muted">📍 ${esc(x.place)} · Contact: ${esc(x.contact)}</span><div class="acts">${(can(x) || isAdmin()) ? `<button class="secondary sm" data-act="resolve" data-id="${esc(x.id)}">${x.resolved ? "Reopen" : "Mark resolved"}</button>` : ""}${delBtn("lost",x)}</div></div></article>`).join("") : empty("No matching posts."); }
  function renderMaterials() { const q = $("materialSearch").value.toLowerCase(); const a = data.materials.filter(m => `${m.title} ${m.subject}`.toLowerCase().includes(q)); $("materialList").innerHTML = a.length ? a.map(m => `<article class="item"><h3>${esc(m.title)}</h3><p>${esc(m.subject)}</p><div class="item-foot">${safeUrl(m.url) ? `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open learning resource ↗</a>` : '<span class="muted">Invalid link</span>'}<div class="acts">${delBtn("materials",m)}</div></div></article>`).join("") : empty("No resources found."); }
  function renderComplaints() { $("complaintList").innerHTML = data.complaints.length ? data.complaints.map(c => { const s = c.status || "Submitted"; return `<article class="item"><span class="tag">${esc(c.category)}</span><h3>${esc(c.title)}</h3><p>${esc(c.details)}</p><div class="item-foot"><span class="muted">${pretty(c.date)}</span><div class="acts"><span class="tag ${s === "Resolved" ? "ok" : "warn"}">${esc(s)}</span>${isAdmin() ? `<select class="sm" data-act="complaint-status" data-id="${esc(c.id)}" aria-label="Complaint status"><option ${s === "Submitted" ? "selected" : ""}>Submitted</option><option ${s === "In review" ? "selected" : ""}>In review</option><option ${s === "Resolved" ? "selected" : ""}>Resolved</option></select>` : ""}${delBtn("complaints",c)}</div></div></article>`; }).join("") : empty("You haven't submitted any complaints."); }
  function renderDashboard() { const up = data.events.filter(e => e.date >= today()).sort((a,b) => a.date.localeCompare(b.date)); $("noticeCount").textContent = data.notices.length; $("eventCount").textContent = up.length; $("lostCount").textContent = data.lost.filter(x => !x.resolved).length; $("materialCount").textContent = data.materials.length; $("recentNotices").innerHTML = data.notices.slice(0,3).map(n => `<div class="notice"><span class="tag">${esc(n.category)}</span><strong>${esc(n.title)}</strong><small>${pretty(n.date)}</small></div>`).join("") || empty("No announcements yet."); $("recentEvents").innerHTML = up.slice(0,3).map(e => { const d = new Date(e.date + "T00:00:00"); return `<div class="event"><div class="datebox">${d.getDate()}<small>${d.toLocaleString("en",{month:"short"}).toUpperCase()}</small></div><div><strong>${esc(e.title)}</strong><div class="muted">${esc(e.place)}</div></div></div>`; }).join("") || empty("No upcoming events."); }
  function renderAll() { renderDashboard(); renderNotices(); renderEvents(); renderLost(); renderMaterials(); renderComplaints(); }
  async function formSubmit(formId, kind, build, success) { $(formId).addEventListener("submit", async e => { e.preventDefault(); try { await saveItem(kind, { ...build(), date: today() }); e.target.reset(); toast(success); } catch (error) { toast(error.message || "Could not save item."); } }); }
  formSubmit("noticeForm", "notices", () => ({title:$("noticeTitle").value.trim(), category:$("noticeCategory").value, body:$("noticeBody").value.trim()}), "Notice saved to Supabase.");
  formSubmit("eventForm", "events", () => ({title:$("eventTitle").value.trim(), date:$("eventDate").value, place:$("eventPlace").value.trim(), description:$("eventDesc").value.trim()}), "Event saved to Supabase.");
  formSubmit("lostForm", "lost", () => ({type:$("lostType").value, item:$("lostItem").value.trim(), place:$("lostPlace").value.trim(), contact:$("lostContact").value.trim(), description:$("lostDescription").value.trim(), resolved:false}), "Lost & Found post saved.");
  formSubmit("materialForm", "materials", () => { const url = $("materialUrl").value.trim(); if (!safeUrl(url)) throw new Error("Please enter a valid http or https link."); return {title:$("materialTitle").value.trim(), subject:$("materialSubject").value.trim(), url}; }, "Study resource saved.");
  formSubmit("complaintForm", "complaints", () => ({title:$("complaintTitle").value.trim(), category:$("complaintCategory").value, details:$("complaintDetails").value.trim(), contact:$("complaintContact").value.trim(), status:"Submitted"}), "Complaint saved securely.");
  document.addEventListener("click", async e => { const go = e.target.closest("[data-go],[data-page]"); if (go) return showPage(go.dataset.go || go.dataset.page); const b = e.target.closest("button[data-act]"); if (!b) return; const {act,id} = b.dataset; try { if (act === "rsvp") { rsvps.has(id) ? rsvps.delete(id) : rsvps.add(id); localStorage.setItem("cc_rsvps", JSON.stringify([...rsvps])); renderEvents(); return; } const kind = b.dataset.col; if (act === "del" && confirm("Delete this item?")) { await deleteItem(kind,id); toast("Deleted."); } if (act === "resolve") { const item = data.lost.find(x => x.id === id); if (item && (item.mine || isAdmin())) { await updateItem("lost", id, {resolved:!item.resolved}); toast("Post updated."); } } } catch (error) { toast(error.message || "Action failed."); } });
  document.addEventListener("change", async e => {
    if (e.target.id === "lostFilter") renderLost();
    if (e.target.matches('[data-act="complaint-status"]')) {
      if (!isAdmin()) return toast("Administrator access required.");
      const item = data.complaints.find(c => c.id === e.target.dataset.id);
      if (!item) return;
      try { await updateItem("complaints", item.id, { status: e.target.value }); toast("Complaint status updated."); }
      catch (error) { toast(error.message || "Could not update complaint."); }
    }
  });
  ["noticeSearch","lostSearch","materialSearch"].forEach(id => $(id).addEventListener("input", () => ({noticeSearch:renderNotices,lostSearch:renderLost,materialSearch:renderMaterials}[id])()));
  $("setName").addEventListener("change", async e => { const name = e.target.value.trim().slice(0,40); try { const {error} = await client.auth.updateUser({data:{full_name:name}}); if (error) throw error; profileName = name || "Student"; $("studentName").textContent = profileName; $("avatar").textContent = profileName[0].toUpperCase(); toast("Profile updated."); } catch (error) { toast(error.message); } });
  $("setTheme").addEventListener("change", e => { theme = e.target.value; localStorage.setItem("cc_theme", theme); document.documentElement.dataset.theme = theme; });
  document.querySelectorAll("nav button").forEach(b => b.addEventListener("click", () => showPage(b.dataset.page)));
  window.addEventListener("hashchange", () => showPage(location.hash.slice(1)));

  async function init() {
    if (!CONFIG?.supabaseUrl || !CONFIG?.supabaseAnonKey || !window.supabase) { showAuth(); authMessage("Supabase configuration missing. Check js/config.js.", true); return; }
    client = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey);
    const {data: {session: currentSession}, error} = await client.auth.getSession();
    if (error) { showAuth(); authMessage(error.message, true); return; }
    session = currentSession;
    if (session) await enterApp(); else showAuth();
    client.auth.onAuthStateChange((_event, nextSession) => { session = nextSession; if (session) enterApp(); else showAuth(); });
  }
  init();
})();
