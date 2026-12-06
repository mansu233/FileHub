import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, updateDoc, collection, query, where, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const auth = getAuth(initializeApp(firebaseConfig));
const db = getFirestore(auth.app);
const $ = id => document.getElementById(id);
const show = id => ["auth", "pending", "home"].forEach(s => $(s).hidden = s !== id);
const setErr = t => $("err").textContent = t || "";
let offUser, offAdmin;

const MSG = {
  "auth/invalid-credential": "Wrong email or password.",
  "auth/email-already-in-use": "That email already has an account.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/too-many-requests": "Too many attempts. Try again in a few minutes.",
  "auth/network-request-failed": "No connection. Check your internet."
};
const msg = e => MSG[e.code] || ("Error: " + (e.code || e.message));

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

function watchRequests() {
  offAdmin?.();
  offAdmin = onSnapshot(query(collection(db, "users"), where("status", "==", "pending")), snap => {
    const box = $("list"); box.textContent = ""; $("count").textContent = snap.size;
    if (!snap.size) { const p = document.createElement("p"); p.className = "empty"; p.textContent = "No requests right now."; box.append(p); return; }
    snap.forEach(d => {
      const u = d.data(), row = document.createElement("div"), info = document.createElement("div");
      row.className = "row";
      const b = document.createElement("b"), s = document.createElement("span");
      b.textContent = u.name; s.textContent = u.email; b.dir = "auto";
      info.append(b, s);
      const ok = document.createElement("button"), no = document.createElement("button");
      ok.className = "ok"; ok.textContent = "Approve";
      no.className = "no"; no.textContent = "Reject";
      ok.onclick = () => updateDoc(doc(db, "users", d.id), { status: "approved" });
      no.onclick = () => updateDoc(doc(db, "users", d.id), { status: "rejected" });
      row.append(info, ok, no); box.append(row);
    });
  });
}

function render(u) {
  if (u && u.status === "approved") {
    $("who").textContent = u.name; $("who").dir = "auto";
    $("role").textContent = u.role === "admin" ? "Admin" : "Member";
    const admin = u.role === "admin";
    $("adminbox").hidden = !admin;
    admin ? watchRequests() : (offAdmin?.(), offAdmin = null);
    return show("home");
  }
  offAdmin?.(); offAdmin = null;
  const bad = u && u.status !== "pending";
  $("ptitle").textContent = bad ? "Account not active" : "Waiting for approval";
  $("pmsg").textContent = bad ? "Contact the admin to get access." : "The admin will approve your account soon.";
  show("pending");
}

onAuthStateChanged(auth, user => {
  offUser?.(); offAdmin?.(); offAdmin = null;
  if (!user) return show("auth");
  offUser = onSnapshot(doc(db, "users", user.uid), s => { if (s.exists()) render(s.data()); else show("pending"); });
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
