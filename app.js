import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, updateDoc, addDoc, getDocs, collection, query, where, onSnapshot, serverTimestamp, arrayUnion, arrayRemove, deleteField } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const auth = getAuth(initializeApp(firebaseConfig));
const db = getFirestore(auth.app);
const $ = id => document.getElementById(id);
const show = id => ["auth", "pending", "home", "mgr"].forEach(s => $(s).hidden = s !== id);
const setErr = t => $("err").textContent = t || "";
const h = (t, p = {}, ...k) => { const e = document.createElement(t); Object.assign(e, p); e.append(...k); return e; };
const sel = (opts, val, on) => { const s = h("select"); opts.forEach(([v, t]) => s.append(h("option", { value: v, textContent: t }))); s.value = val; if (on) s.onchange = () => on(s.value); return s; };

const ROLES = ["viewer", "uploader", "editor", "owner"];
const L = { viewer: "Viewer", uploader: "Uploader", editor: "Editor", owner: "Owner" };
let me, users = [], managers = [], openId = null, offUser, offAdmin, offMgr;

const MSG = {
  "auth/invalid-credential": "Wrong email or password.",
  "auth/email-already-in-use": "That email already has an account.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/too-many-requests": "Too many attempts. Try again in a few minutes.",
  "auth/network-request-failed": "No connection. Check your internet."
};
const msg = e => MSG[e.code] || ("Something went wrong (" + (e.code || e.message) + ")");

function tab(n) {
  $("signin").hidden = n !== 1; $("signup").hidden = n !== 2;
  $("t1").setAttribute("aria-selected", n === 1); $("t2").setAttribute("aria-selected", n === 2);
  setErr();
}
$("t1").onclick = () => tab(1);
$("t2").onclick = () => tab(2);

$("signin").onsubmit = async e => {
  e.preventDefault(); setErr();
  try { await signInWithEmailAndPassword(auth, $("e1").value.trim(), $("p1").value); }
  catch (x) { setErr(msg(x)); }
};

$("signup").onsubmit = async e => {
  e.preventDefault(); setErr();
  const pw = $("p2").value, email = $("e2").value.trim(), name = $("n2").value.trim();
  if (!/^\d{6}$/.test(pw)) return setErr("Password must be exactly 6 digits.");
  try {
    const c = await createUserWithEmailAndPassword(auth, email, pw);
    await setDoc(doc(db, "users", c.user.uid), { name, email, role: "member", status: "pending", createdAt: serverTimestamp() });
  } catch (x) { setErr(msg(x)); }
};

$("out1").onclick = $("out2").onclick = () => signOut(auth);

/* ---------- users ---------- */
async function loadUsers() {
  const s = await getDocs(query(collection(db, "users"), where("status", "==", "approved")));
  users = s.docs.map(d => ({ id: d.id, ...d.data() }));
  const o = $("mo"), keep = o.value; o.textContent = "";
  users.forEach(u => o.append(h("option", { value: u.id, textContent: u.name + " (" + u.email + ")" })));
  if (keep) o.value = keep;
}

function watchRequests() {
  offAdmin?.();
  offAdmin = onSnapshot(query(collection(db, "users"), where("status", "==", "pending")), snap => {
    loadUsers();
    const box = $("list"); box.textContent = ""; $("count").textContent = snap.size;
    if (!snap.size) { box.append(h("p", { className: "empty", textContent: "No requests right now." })); return; }
    snap.forEach(d => {
      const u = d.data();
      box.append(h("div", { className: "row" },
        h("div", {}, h("b", { dir: "auto", textContent: u.name }), h("span", { textContent: u.email })),
        h("button", { className: "ok", textContent: "Approve", onclick: () => updateDoc(doc(db, "users", d.id), { status: "approved" }) }),
        h("button", { className: "no", textContent: "Reject", onclick: () => updateDoc(doc(db, "users", d.id), { status: "rejected" }) })));
    });
  });
}

/* ---------- managers ---------- */
function watchManagers() {
  offMgr?.();
  const col = collection(db, "managers");
  const q = me.role === "admin" ? col : query(col, where("memberIds", "array-contains", me.uid));
  offMgr = onSnapshot(q, s => {
    managers = s.docs.map(d => ({ id: d.id, ...d.data() }));
    drawManagers(); if (openId) drawManager();
  }, x => console.error(x));
}

function drawManagers() {
  const box = $("mgrs"); box.textContent = "";
  if (!managers.length) box.append(h("p", { className: "empty", textContent: me.role === "admin" ? "No managers yet. Create the first one below." : "You are not in any manager yet. Ask the admin to add you." }));
  [...managers].sort((a, b) => a.name.localeCompare(b.name)).forEach(m => {
    const r = m.roles[me.uid];
    box.append(h("button", { className: "mrow", onclick: () => openMgr(m.id) },
      h("b", { dir: "auto", textContent: m.name }), h("span", { textContent: r ? L[r] : "Admin view" })));
  });
}

async function openMgr(id) { openId = id; await loadUsers(); drawManager(); show("mgr"); }
function closeMgr() { openId = null; show("home"); }
$("back").onclick = closeMgr;

function drawManager() {
  const m = managers.find(x => x.id === openId); if (!m) return closeMgr();
  const ref = doc(db, "managers", m.id);
  $("mname").textContent = m.name; $("mname").dir = "auto";
  const can = me.role === "admin" || m.roles[me.uid] === "owner";
  const box = $("members"); box.textContent = "";
  m.memberIds.forEach(id => {
    const u = users.find(x => x.id === id) || { name: "Unknown user", email: "" }, role = m.roles[id];
    const row = h("div", { className: "row" }, h("div", {}, h("b", { dir: "auto", textContent: u.name }), h("span", { textContent: u.email })));
    if (can && id !== me.uid) {
      row.append(sel(ROLES.map(r => [r, L[r]]), role, v => updateDoc(ref, { ["roles." + id]: v })),
        h("button", { className: "no", textContent: "Remove", onclick: () => confirm("Remove this member?") && updateDoc(ref, { memberIds: arrayRemove(id), ["roles." + id]: deleteField() }) }));
    } else row.append(h("span", { textContent: L[role] || "" }));
    box.append(row);
  });
  $("addbox").hidden = !can;
  const a = $("addrow"); a.textContent = "";
  const free = users.filter(u => !m.memberIds.includes(u.id));
  if (!free.length) { a.append(h("p", { className: "empty", textContent: "Everyone approved is already a member." })); return; }
  const us = sel(free.map(u => [u.id, u.name + " (" + u.email + ")"]), free[0].id), rs = sel(ROLES.slice(0, 3).map(r => [r, L[r]]), "viewer");
  a.append(us, rs, h("button", { className: "btn", textContent: "Add member", onclick: () => updateDoc(ref, { memberIds: arrayUnion(us.value), ["roles." + us.value]: rs.value }) }));
}

$("newmgr").onsubmit = async e => {
  e.preventDefault();
  const name = $("mn").value.trim(), owner = $("mo").value;
  if (!name || !owner) return;
  try {
    await addDoc(collection(db, "managers"), { name, createdBy: me.uid, memberIds: [owner], roles: { [owner]: "owner" }, createdAt: serverTimestamp() });
    $("mn").value = "";
  } catch (x) { alert(msg(x)); }
};

/* ---------- screens ---------- */
function render(u, uid) {
  if (u && u.status === "approved") {
    me = { ...u, uid };
    $("who").textContent = u.name; $("who").dir = "auto";
    $("role").textContent = u.role === "admin" ? "Admin" : "Member";
    const admin = u.role === "admin";
    $("adminbox").hidden = !admin; $("newmgr").hidden = !admin;
    if (admin) watchRequests(); else { offAdmin?.(); offAdmin = null; loadUsers(); }
    if (!offMgr) watchManagers();
    if (!openId) show("home");
    return;
  }
  offAdmin?.(); offAdmin = null; offMgr?.(); offMgr = null; openId = null;
  const bad = u && u.status !== "pending";
  $("ptitle").textContent = bad ? "Account not active" : "Waiting for approval";
  $("pmsg").textContent = bad ? "Contact the admin to get access." : "The admin will approve your account soon.";
  show("pending");
}

onAuthStateChanged(auth, user => {
  offUser?.(); offAdmin?.(); offMgr?.(); offAdmin = offMgr = null; openId = null;
  if (!user) return show("auth");
  offUser = onSnapshot(doc(db, "users", user.uid), s => { if (s.exists()) render(s.data(), user.uid); else show("pending"); });
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
