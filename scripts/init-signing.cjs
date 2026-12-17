// One-time, run by the repository owner before the first release.
// This dedicated key is unrelated to any GitHub user key or Authenticode certificate.
const fs = require("node:fs"), crypto = require("node:crypto")
const {execFileSync} = require("node:child_process")
const target = "windows/public-key.xml", repo = "LimingDusk/flowledger"
if (fs.existsSync(target)) throw Error("Key already initialized; do not rotate in-place")
const current = execFileSync("gh", ["secret","list","-R",repo,"--json","name"], {encoding:"utf8"})
if (JSON.parse(current).some(s=>s.name==="FLOWLEDGER_SIGNING_KEY")) throw Error("A release key exists")
const {privateKey,publicKey}=crypto.generateKeyPairSync("rsa",{modulusLength:3072})
const b64=s=>Buffer.from(s,"base64url").toString("base64")
const pub=publicKey.export({format:"jwk"})
const xml="<RSAKeyValue><Modulus>"+b64(pub.n)+"</Modulus><Exponent>"+b64(pub.e)+"</Exponent></RSAKeyValue>"
fs.writeFileSync(target,xml+"\n",{flag:"wx"})
execFileSync("gh",["secret","set","FLOWLEDGER_SIGNING_KEY","--repo",repo],{
 input:privateKey.export({format:"pem",type:"pkcs8"}),stdio:["pipe","ignore","inherit"]
})
console.log("Created dedicated release signing key and pinned its public key.")

