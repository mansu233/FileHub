import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, updateDoc, addDoc, getDocs, collection, query, where, onSnapshot, serverTimestamp, arrayUnion, arrayRemove, deleteField } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

const auth = getAuth(initializeApp(firebaseConfig));
const db = getFirestore(auth.app);
const $ = id => document.getElementById(id);
const h = (t, p = {}, ...k) => { const e = document.createElement(t); Object.assign(e, p); e.append(...k); return e; };
const sel = (opts, val, on) => { const s = h("select"); opts.forEach(([v, t]) => s.append(h("option", { value: v, textContent: t }))); s.value = val; if (on) s.onchange = () => on(s.value); return s; };
const screen = id => { ["auth", "pending", "app"].forEach(s => $(s).hidden = s !== id); $("nav").hidden = id !== "app"; };
const view = v => { cur = v; ["spaces", "space", "me"].forEach(x => $("v-" + x).hidden = x !== v); $("n-spaces").setAttribute("aria-current", v !== "me"); $("n-me").setAttribute("aria-current", v === "me"); scrollTo(0, 0); };
const setErr = t => $("err").textContent = t || "";

const TYPES = { family: ["Family", "Relaxed rules for everyday files"], case: ["Case file", "Originals kept unchanged"], work: ["Work", "Standard rules for co-workers"], custom: ["Custom", "You choose the rules"] };
const ROLES = ["viewer", "uploader", "editor", "owner"];
const L = { viewer: "Viewer", uploader: "Uploader", editor: "Editor", owner: "Owner" };
let me, cur = "spaces", users = [], spaces = [], openId = null, offUser, offAdmin, offSp;

const MSG = {
  "auth/invalid-credential": "Wrong email or password.",
  "auth/email-already-in-use": "That email already has an account.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/too-many-requests": "Too many attempts. Try again in a few minutes.",
  "auth/network-request-failed": "No connection. Check your internet."
};
const msg = e => MSG[e.code] || ("Something went wrong (" + (e.code || e.message) + ")");

/* ---------- sign in / join ---------- */
function tab(n) {
  $("signin").hidden = n !== 1; $("signup").hidden = n !== 2;
  $("t1").setAttribute("aria-selected", n === 1); $("t2").setAttribute("aria-selected", n === 2); setErr();
}
$("t1").onclick = () => tab(1);
$("t2").onclick = () => tab(2);
$("signin").onsubmit = async e => {
  e.preventDefault(); setErr();
  try { await signInWithEmailAndPassword(auth, $("e1").value.trim(), $("p1").value); } catch (x) { setErr(msg(x)); }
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
$("n-spaces").onclick = () => view("spaces");
$("n-me").onclick = () => view("me");
$("back").onclick = () => { openId = null; view("spaces"); };

/* ---------- people ---------- */
async function loadUsers() {
  const s = await getDocs(query(collection(db, "users"), where("status", "==", "approved")));
  users = s.docs.map(d => ({ id: d.id, ...d.data() }));
  const o = $("so"), keep = o.value; o.textContent = "";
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

/* ---------- spaces ---------- */
function watchSpaces() {
  offSp?.();
  const col = collection(db, "spaces");
  const q = me.role === "admin" ? col : query(col, where("memberIds", "array-contains", me.uid));
  offSp = onSnapshot(q, s => {
    spaces = s.docs.map(d => ({ id: d.id, ...d.data() }));
    drawSpaces(); if (openId) drawSpace();
  }, x => console.error(x));
}

function drawSpaces() {
  const box = $("spaces"); box.textContent = "";
  if (!spaces.length) box.append(h("div", { className: "card" }, h("p", { className: "empty", textContent: me.role === "admin" ? "No spaces yet. Create your first one below." : "You are not in any space yet. Ask the admin to add you." })));
  [...spaces].sort((a, b) => a.name.localeCompare(b.name)).forEach(m => {
    const r = m.roles[me.uid];
    box.append(h("button", { className: "srow", onclick: () => openSpace(m.id) },
      h("b", { dir: "auto", textContent: m.name }), h("em", { className: "chip", textContent: TYPES[m.type][0] }),
      h("span", { textContent: r ? L[r] : "Admin view" })));
  });
}

async function openSpace(id) { openId = id; await loadUsers(); drawSpace(); view("space"); }

function drawSpace() {
  const m = spaces.find(x => x.id === openId); if (!m) { openId = null; return view("spaces"); }
  const ref = doc(db, "spaces", m.id);
  $("sname").textContent = m.name; $("sname").dir = "auto";
  $("stype").textContent = TYPES[m.type][0] + " · " + TYPES[m.type][1];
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

Object.entries(TYPES).forEach(([k, v]) => $("st").append(h("option", { value: k, textContent: v[0] + " - " + v[1] })));
$("newspace").onsubmit = async e => {
  e.preventDefault();
  const name = $("sn").value.trim(), owner = $("so").value, type = $("st").value;
  if (!name || !owner) return;
  try {
    await addDoc(collection(db, "spaces"), { name, type, createdBy: me.uid, memberIds: [owner], roles: { [owner]: "owner" }, createdAt: serverTimestamp() });
    $("sn").value = "";
  } catch (x) { alert(msg(x)); }
};

/* ---------- session ---------- */
function render(u, uid) {
  if (u && u.status === "approved") {
    me = { ...u, uid };
    $("who").textContent = u.name; $("who").dir = "auto";
    $("role").textContent = u.role === "admin" ? "Admin" : "Member";
    const admin = u.role === "admin";
    $("adminbox").hidden = !admin; $("newspace").hidden = !admin;
    if (admin) watchRequests(); else { offAdmin?.(); offAdmin = null; loadUsers(); }
    if (!offSp) watchSpaces();
    screen("app"); view(cur);
    return;
  }
  offAdmin?.(); offAdmin = null; offSp?.(); offSp = null; openId = null;
  const bad = u && u.status !== "pending";
  $("ptitle").textContent = bad ? "Account not active" : "Waiting for approval";
  $("pmsg").textContent = bad ? "Contact the admin to get access." : "The admin will approve your account soon.";
  screen("pending");
}

onAuthStateChanged(auth, user => {
  offUser?.(); offAdmin?.(); offSp?.(); offAdmin = offSp = null; openId = null; cur = "spaces";
  if (!user) return screen("auth");
  offUser = onSnapshot(doc(db, "users", user.uid), s => { if (s.exists()) render(s.data(), user.uid); else screen("pending"); });
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
