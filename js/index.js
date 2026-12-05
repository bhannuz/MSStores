const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const crypto = require("crypto");

admin.initializeApp();

exports.resetShopCode = onCall({ region: "asia-south1" }, async req => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = admin.firestore();
  const a = await db.doc(`admins/${req.auth.uid}`).get();
  if (!a.exists) throw new HttpsError("permission-denied", "Admin only.");

  const shopId = req.data && req.data.shopId;
  if (!shopId) throw new HttpsError("invalid-argument", "shopId is missing.");
  const shop = await db.doc(`shops/${shopId}`).get();
  if (!shop.exists) throw new HttpsError("not-found", "Shop not found.");

  const sha = c => crypto.createHash("sha256").update(c).digest("hex");
  let code, h;
  for (let i = 0; i < 20; i++) {
    code = String(crypto.randomInt(100000, 1000000));
    h = sha(code);
    if (!(await db.doc(`codeIndex/${h}`).get()).exists) break;
  }

  await admin.auth().updateUser(shopId, { password: code });
  await db.doc(`codeIndex/${h}`).set({ email: shop.data().email, uid: shopId });
  await db.doc(`shops/${shopId}`).update({ code });
  return { code };
});
