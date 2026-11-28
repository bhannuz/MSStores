import { auth } from "./firebase.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const $ = id => document.getElementById(id);

onAuthStateChanged(auth, user => {
  $("login").hidden = !!user;
  $("app").hidden = !user;
  if (user) document.dispatchEvent(new CustomEvent("signedin", { detail: user }));
});

$("login-btn").onclick = async () => {
  $("login-error").textContent = "";
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
  } catch (e) {
    $("login-error").textContent = "Wrong email or password. Try again.";
  }
};

$("logout-btn").onclick = () => signOut(auth);

document.querySelectorAll(".bottomnav button").forEach(b => {
  b.onclick = () => {
    const t = b.dataset.tab;
    document.querySelectorAll(".bottomnav button").forEach(x => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach(x => x.hidden = x.id !== "tab-" + t);
    document.dispatchEvent(new CustomEvent("tabchange", { detail: t }));
  };
});
