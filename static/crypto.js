// E2EE Криптография Catty Messenger (ECDH P-256 + HKDF-SHA256 + AES-GCM-256 + Связка и ротация ключей)

const DEFAULT_KEY_ROTATE_HOURS = 4; // Автосмена активного ключа по умолчанию каждые 4 часа
const KEY_ROTATE_ALLOWED_HOURS = [1, 2, 4, 12];

function _currentKeyUser(username) {
    if (username) return String(username);
    if (typeof me === "string" && me) return me;
    return localStorage.getItem("catty_me") || "";
}

function getKeyRotateHours(username) {
    const u = _currentKeyUser(username);
    const keys = [
        u ? `catty_key_rotate_hours_${u}` : "",
        "catty_key_rotate_hours",
    ].filter(Boolean);
    for (const k of keys) {
        try {
            const val = Number(localStorage.getItem(k));
            if (KEY_ROTATE_ALLOWED_HOURS.includes(val)) return val;
        } catch (e) {}
    }
    return DEFAULT_KEY_ROTATE_HOURS;
}

function setKeyRotateHours(hours, username) {
    const h = KEY_ROTATE_ALLOWED_HOURS.includes(Number(hours)) ? Number(hours) : DEFAULT_KEY_ROTATE_HOURS;
    const u = _currentKeyUser(username);
    try {
        localStorage.setItem("catty_key_rotate_hours", String(h));
        if (u) localStorage.setItem(`catty_key_rotate_hours_${u}`, String(h));
    } catch (e) {}
    return h;
}

function getKeyRotateIntervalMs(username) {
    return getKeyRotateHours(username) * 60 * 60 * 1000;
}

function _keyringStorageKey(username) {
    const u = _currentKeyUser(username);
    return u ? `catty_keyring_${u}` : "catty_keyring_default";
}

const _keyringMemCache = new Map();
let _vaultMasterKeyPromise = null;
let _vaultWriteQueue = Promise.resolve();

function _hasEncryptedVaultSupport() {
    return Boolean(typeof window !== "undefined" && window.indexedDB && window.crypto && window.crypto.subtle);
}

// Хранилище ключей в IndexedDB с неэкспортируемым ключом AES-GCM-256
function _openKeyIdb() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("No IndexedDB"));
        const req = indexedDB.open("CattyVaultDB", 2);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("vault")) {
                db.createObjectStore("vault");
            }
            if (!db.objectStoreNames.contains("vault_keys")) {
                db.createObjectStore("vault_keys");
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IDB error"));
    });
}

async function _getOrCreateVaultMasterKey() {
    if (_vaultMasterKeyPromise) return _vaultMasterKeyPromise;
    _vaultMasterKeyPromise = (async () => {
        const db = await _openKeyIdb();
        try {
            const existing = await new Promise((resolve, reject) => {
                const tx = db.transaction("vault_keys", "readonly");
                const r = tx.objectStore("vault_keys").get("master_wrap_key");
                r.onsuccess = () => resolve(r.result || null);
                r.onerror = () => reject(r.error);
            });
            if (existing && typeof existing === "object" && existing.type === "secret") {
                return existing;
            }
            const generated = await crypto.subtle.generateKey(
                { name: "AES-GCM", length: 256 },
                false,
                ["encrypt", "decrypt"]
            );
            await new Promise((resolve, reject) => {
                const tx = db.transaction("vault_keys", "readwrite");
                tx.objectStore("vault_keys").put(generated, "master_wrap_key");
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            return generated;
        } finally {
            try { db.close(); } catch (e) {}
        }
    })().catch((err) => {
        _vaultMasterKeyPromise = null;
        throw err;
    });
    return _vaultMasterKeyPromise;
}

function cattyVaultSet(key, value) {
    const task = async () => {
        try {
            const plainStr = typeof value === "string" ? value : JSON.stringify(value);
            let storedVal = plainStr;
            if (_hasEncryptedVaultSupport()) {
                const wrapKey = await _getOrCreateVaultMasterKey();
                const iv = crypto.getRandomValues(new Uint8Array(12));
                const aad = new TextEncoder().encode(`CattyVault-v2:${key}`);
                const ct = await crypto.subtle.encrypt(
                    { name: "AES-GCM", iv, additionalData: aad },
                    wrapKey,
                    new TextEncoder().encode(plainStr)
                );
                storedVal = {
                    __enc: 1,
                    v: 2,
                    iv: bufferToBase64(iv),
                    ct: bufferToBase64(ct),
                };
            }
            const db = await _openKeyIdb();
            try {
                await new Promise((resolve, reject) => {
                    const tx = db.transaction("vault", "readwrite");
                    tx.objectStore("vault").put(storedVal, key);
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                });
            } finally {
                try { db.close(); } catch (e) {}
            }
        } catch (e) {
            try { console.warn("[CattyCrypto] Ошибка записи в IndexedDB:", key, e); } catch (_e) {}
            throw e;
        }
    };
    _vaultWriteQueue = _vaultWriteQueue.then(task, task);
    return _vaultWriteQueue;
}

function cattyVaultRemove(key) {
    const task = async () => {
        try {
            const db = await _openKeyIdb();
            try {
                await new Promise((resolve, reject) => {
                    const tx = db.transaction("vault", "readwrite");
                    tx.objectStore("vault").delete(key);
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                });
            } finally {
                try { db.close(); } catch (e) {}
            }
        } catch (e) {
            try { console.warn("[CattyCrypto] Ошибка удаления из IndexedDB:", key, e); } catch (_e) {}
        }
    };
    _vaultWriteQueue = _vaultWriteQueue.then(task, task);
    return _vaultWriteQueue;
}

async function cattyVaultGet(key) {
    try {
        await _vaultWriteQueue.catch(() => {});
        const db = await _openKeyIdb();
        let val = null;
        try {
            val = await new Promise((resolve, reject) => {
                const tx = db.transaction("vault", "readonly");
                const r = tx.objectStore("vault").get(key);
                r.onsuccess = () => resolve(r.result ?? null);
                r.onerror = () => reject(r.error);
            });
        } finally {
            try { db.close(); } catch (e) {}
        }
        if (val && typeof val === "object" && val.__enc === 1 && val.iv && val.ct) {
            const wrapKey = await _getOrCreateVaultMasterKey();
            const iv = new Uint8Array(base64ToBuffer(val.iv));
            const ct = base64ToBuffer(val.ct);
            const aad = new TextEncoder().encode(`CattyVault-v2:${key}`);
            const pt = await crypto.subtle.decrypt(
                { name: "AES-GCM", iv, additionalData: aad },
                wrapKey,
                ct
            );
            return new TextDecoder().decode(pt);
        }
        if (val !== null) {
            return { __legacyPlain: true, data: val };
        }
        return null;
    } catch (e) {
        try { console.warn("[CattyCrypto] Ошибка чтения из IndexedDB:", key, e); } catch (_e) {}
        return null;
    }
}

// Быстрое преобразование в/из base64 чанками (без O(N^2) конкатенации)
function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
        chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(""));
}

function base64ToBuffer(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

function _canonicalPubString(pubKeyJwk) {
    const parsed = typeof pubKeyJwk === "string" ? JSON.parse(pubKeyJwk) : pubKeyJwk;
    if (!parsed || typeof parsed !== "object") throw new Error("Некорректный JWK-ключ");
    return JSON.stringify({
        crv: parsed.crv ?? null,
        kty: parsed.kty ?? null,
        x: parsed.x ?? null,
        y: parsed.y ?? null,
    });
}

// Короткий ID ключа (совпадает с db._compute_kid на сервере)
async function getKeyId(pubKeyJwk) {
    const canonical = _canonicalPubString(pubKeyJwk);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
    const bytes = Array.from(new Uint8Array(digest)).slice(0, 6);
    return bytes.map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

// Отпечаток публичного ключа (для TOFU и визуальной сверки)
async function getKeyFingerprint(pubKeyJwkStr) {
    const canonical = _canonicalPubString(pubKeyJwkStr);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
    const bytes = Array.from(new Uint8Array(digest)).slice(0, 8);
    return bytes.map((b) => b.toString(16).padStart(2, "0")).join(":").toUpperCase();
}

function _syncLegacyKeysFromRing(ring, username) {
    if (!ring || !Array.isArray(ring.keys) || ring.keys.length === 0) return;
    const active = ring.keys.find((k) => k.kid === ring.activeKid) || ring.keys[0];
    if (!active) return;
    try {
        localStorage.setItem("catty_pub_key", JSON.stringify(active.pub));
        const u = _currentKeyUser(username);
        if (u) localStorage.setItem("catty_keys_owner", u);
        if (_hasEncryptedVaultSupport()) {
            localStorage.removeItem("catty_priv_key");
        }
    } catch (e) {}
}

const MAX_KEYRING_KEYS = 250;

function saveKeyringSync(ring, username) {
    if (!ring || !Array.isArray(ring.keys)) return Promise.resolve(false);
    const sKey = _keyringStorageKey(username);
    const serialized = JSON.stringify(ring);
    _keyringMemCache.set(sKey, { raw: serialized, parsed: ring });
    let writePromise = Promise.resolve(true);
    if (_hasEncryptedVaultSupport()) {
        writePromise = cattyVaultSet(sKey, serialized)
            .then(() => true)
            .catch((e) => {
                try { console.warn("[CattyCrypto] Не удалось сохранить связку ключей:", e); } catch (_e) {}
                return false;
            });
        try {
            localStorage.removeItem(sKey);
            localStorage.removeItem("catty_priv_key");
        } catch (e) {}
    } else {
        try {
            localStorage.setItem(sKey, serialized);
        } catch (e) {
            try { console.warn("[CattyCrypto] Не удалось сохранить связку в localStorage:", e); } catch (_e) {}
            writePromise = Promise.resolve(false);
        }
    }
    _syncLegacyKeysFromRing(ring, username);
    return writePromise;
}

async function saveKeyring(ring, username) {
    return await saveKeyringSync(ring, username);
}

async function loadKeyring(username) {
    const u = _currentKeyUser(username);
    const sKey = _keyringStorageKey(u);
    let ring = null;
    let mutated = false;

    const cached = _keyringMemCache.get(sKey);
    if (cached && cached.parsed && Array.isArray(cached.parsed.keys) && cached.parsed.keys.length > 0) {
        return cached.parsed;
    }

    const idbRaw = await cattyVaultGet(sKey);
    if (idbRaw !== null) {
        try {
            const unwrapped = (idbRaw && typeof idbRaw === "object" && idbRaw.__legacyPlain)
                ? (mutated = true, idbRaw.data)
                : idbRaw;
            const parsed = typeof unwrapped === "string" ? JSON.parse(unwrapped) : unwrapped;
            if (parsed && Array.isArray(parsed.keys) && parsed.keys.length > 0) {
                ring = parsed;
            }
        } catch (e) {
            ring = null;
        }
    }

    if (!ring || !Array.isArray(ring.keys) || ring.keys.length === 0) {
        try {
            const raw = localStorage.getItem(sKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && Array.isArray(parsed.keys) && parsed.keys.length > 0) {
                    ring = parsed;
                    mutated = true;
                }
            }
        } catch (e) {
            ring = null;
        }
    }

    // Миграция со старых одиночных ключей localStorage (если это тот же пользователь)
    if (!ring || !Array.isArray(ring.keys) || ring.keys.length === 0) {
        const owner = localStorage.getItem("catty_keys_owner");
        const legPriv = localStorage.getItem("catty_priv_key");
        const legPub = localStorage.getItem("catty_pub_key");
        if (legPriv && legPub && (!owner || !u || owner === u)) {
            try {
                const privObj = JSON.parse(legPriv);
                const pubObj = JSON.parse(legPub);
                const kid = await getKeyId(pubObj);
                ring = {
                    version: 2,
                    activeKid: kid,
                    lastRotatedAt: Date.now(),
                    keys: [{ kid, priv: privObj, pub: pubObj, createdAt: Date.now() }],
                };
                mutated = true;
            } catch (e) {
                ring = null;
            }
        }
    }

    if (ring && Array.isArray(ring.keys) && ring.keys.length > 0) {
        if (!ring.activeKid) {
            ring.activeKid = ring.keys[0].kid;
            mutated = true;
        }
        _keyringMemCache.set(sKey, { raw: JSON.stringify(ring), parsed: ring });
        if (mutated) {
            saveKeyringSync(ring, u);
        } else if (_hasEncryptedVaultSupport()) {
            try {
                localStorage.removeItem(sKey);
                localStorage.removeItem("catty_priv_key");
            } catch (e) {}
        }
        return ring;
    }
    return null;
}

function mergeKeyrings(ringA, ringB) {
    const byKid = new Map();
    const all = [
        ...(ringA && Array.isArray(ringA.keys) ? ringA.keys : []),
        ...(ringB && Array.isArray(ringB.keys) ? ringB.keys : []),
    ];
    for (const item of all) {
        if (!item || !item.kid || !item.priv || !item.pub) continue;
        const prev = byKid.get(item.kid);
        if (!prev || (item.createdAt || 0) > (prev.createdAt || 0)) {
            byKid.set(item.kid, item);
        }
    }
    const keys = Array.from(byKid.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (keys.length === 0) return null;
    const newestKid = keys[0].kid;
    const rotA = (ringA && ringA.lastRotatedAt) || 0;
    const rotB = (ringB && ringB.lastRotatedAt) || 0;
    const preferredActive = rotB > rotA && ringB && ringB.activeKid ? ringB.activeKid : (ringA && ringA.activeKid) || newestKid;
    const activeKid = byKid.has(preferredActive) ? preferredActive : newestKid;
    return {
        version: 2,
        activeKid,
        lastRotatedAt: Math.max(rotA, rotB, keys[0].createdAt || Date.now()),
        keys: keys.slice(0, MAX_KEYRING_KEYS),
    };
}

async function generateNewKeyEntry() {
    const keyPair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveKey", "deriveBits"]
    );
    const exportedPub = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const exportedPriv = await crypto.subtle.exportKey("jwk", keyPair.privateKey);
    const kid = await getKeyId(exportedPub);
    return {
        kid,
        priv: exportedPriv,
        pub: exportedPub,
        createdAt: Date.now(),
    };
}

// Генерация / добавление нового активного ключа в связку (ротация без потери старых ключей)
async function rotateKeyring(username, force = false) {
    const u = _currentKeyUser(username);
    let ring = await loadKeyring(u);
    if (!ring) {
        const entry = await generateNewKeyEntry();
        ring = {
            version: 2,
            activeKid: entry.kid,
            lastRotatedAt: entry.createdAt,
            keys: [entry],
        };
        await saveKeyring(ring, u);
        return { ring, entry, rotated: true };
    }
    const age = Date.now() - (ring.lastRotatedAt || 0);
    if (!force && age < getKeyRotateIntervalMs(u)) {
        const cur = ring.keys.find((k) => k.kid === ring.activeKid) || ring.keys[0];
        return { ring, entry: cur, rotated: false };
    }
    const entry = await generateNewKeyEntry();
    ring.keys = [entry, ...ring.keys.filter((k) => k.kid !== entry.kid)].slice(0, MAX_KEYRING_KEYS);
    ring.activeKid = entry.kid;
    ring.lastRotatedAt = entry.createdAt;
    await saveKeyring(ring, u);
    return { ring, entry, rotated: true };
}

// Совместимая генерация ключей (добавляет ключ в связку для текущего пользователя)
async function generateKeys(username) {
    const res = await rotateKeyring(username, true);
    return JSON.stringify(res.entry.pub);
}

async function getActivePubKeyStr(username) {
    const ring = await loadKeyring(username);
    if (ring && ring.keys.length > 0) {
        const active = ring.keys.find((k) => k.kid === ring.activeKid) || ring.keys[0];
        return JSON.stringify(active.pub);
    }
    return localStorage.getItem("catty_pub_key");
}

async function getActiveKeyPairMeta(username) {
    const ring = await loadKeyring(username);
    if (ring && ring.keys.length > 0) {
        const active = ring.keys.find((k) => k.kid === ring.activeKid) || ring.keys[0];
        return {
            kid: active.kid,
            pubStr: JSON.stringify(active.pub),
            privObj: active.priv,
            ring,
        };
    }
    return null;
}

// Восстановление приватного ключа (по kid или активного)
async function getPrivateKey(kid = null, username = null) {
    const ring = await loadKeyring(username);
    if (ring && ring.keys.length > 0) {
        const entry = kid
            ? ring.keys.find((k) => k.kid === kid) || null
            : ring.keys.find((k) => k.kid === ring.activeKid) || ring.keys[0];
        if (!entry || !entry.priv) return null;
        return await crypto.subtle.importKey(
            "jwk",
            entry.priv,
            { name: "ECDH", namedCurve: "P-256" },
            false,
            ["deriveKey", "deriveBits"]
        );
    }
    const privJwk = localStorage.getItem("catty_priv_key");
    if (!privJwk) return null;
    return await crypto.subtle.importKey(
        "jwk",
        JSON.parse(privJwk),
        { name: "ECDH", namedCurve: "P-256" },
        false,
        ["deriveKey", "deriveBits"]
    );
}

async function getAllPrivateKeys(username = null) {
    const ring = await loadKeyring(username);
    const out = [];
    if (ring && ring.keys.length > 0) {
        const ordered = [
            ...ring.keys.filter((k) => k.kid === ring.activeKid),
            ...ring.keys.filter((k) => k.kid !== ring.activeKid),
        ];
        for (const k of ordered) {
            try {
                const imported = await crypto.subtle.importKey(
                    "jwk",
                    k.priv,
                    { name: "ECDH", namedCurve: "P-256" },
                    false,
                    ["deriveKey", "deriveBits"]
                );
                out.push({ kid: k.kid, key: imported });
            } catch (e) {}
        }
        return out;
    }
    const single = await getPrivateKey(null, username);
    return single ? [{ kid: "", key: single }] : [];
}

function _peerFpsStorageKey() {
    let u = "default";
    try {
        u = (typeof me === "string" && me) ? me : (localStorage.getItem("catty_me") || "default");
    } catch (e) {}
    return `catty_peer_fps_${u}`;
}

function _loadPeerFpsPins() {
    const key = _peerFpsStorageKey();
    try {
        const raw = localStorage.getItem(key);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") return parsed;
        }
        const legacy = localStorage.getItem("catty_peer_fps");
        if (legacy) {
            const parsedLegacy = JSON.parse(legacy);
            if (parsedLegacy && typeof parsedLegacy === "object") return parsedLegacy;
        }
    } catch (e) {}
    return {};
}

// Проверка смены ключа собеседника (TOFU)
async function checkPeerKey(username, pubKeyJwkStr) {
    const newFp = await getKeyFingerprint(pubKeyJwkStr);
    const key = _peerFpsStorageKey();
    const pins = _loadPeerFpsPins();
    const oldFp = pins[username];
    if (!oldFp) {
        pins[username] = newFp;
        try { localStorage.setItem(key, JSON.stringify(pins)); } catch (e) {}
        return { changed: false, fp: newFp };
    }
    if (oldFp !== newFp) {
        return { changed: true, oldFp, newFp };
    }
    return { changed: false, fp: newFp };
}

function acceptPeerKeyChange(username, newFp) {
    const key = _peerFpsStorageKey();
    const pins = _loadPeerFpsPins();
    pins[username] = newFp;
    try { localStorage.setItem(key, JSON.stringify(pins)); } catch (e) {}
}

// Вывод ключа AES-GCM-256 через ECDH + HKDF-SHA256
async function _deriveHkdfAesKey(myPrivKey, peerPubKey, salt, usages) {
    const sharedBits = await crypto.subtle.deriveBits(
        { name: "ECDH", public: peerPubKey },
        myPrivKey,
        256
    );
    const ikm = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
        {
            name: "HKDF",
            hash: "SHA-256",
            salt: salt,
            info: new TextEncoder().encode("CattyMessenger-E2EE-v2"),
        },
        ikm,
        { name: "AES-GCM", length: 256 },
        false,
        usages
    );
}

function _buildAad(contextStr) {
    return contextStr ? new TextEncoder().encode(contextStr) : undefined;
}

async function _encryptWithPriv(myPrivKey, peerPubKeyJwk, plaintext, contextStr = "") {
    const peerPubKey = await crypto.subtle.importKey(
        "jwk",
        typeof peerPubKeyJwk === "string" ? JSON.parse(peerPubKeyJwk) : peerPubKeyJwk,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        []
    );
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aesKey = await _deriveHkdfAesKey(myPrivKey, peerPubKey, salt, ["encrypt"]);
    const encoded = new TextEncoder().encode(plaintext);

    const params = { name: "AES-GCM", iv: iv };
    const aad = _buildAad(contextStr);
    if (aad) params.additionalData = aad;

    const ciphertext = await crypto.subtle.encrypt(params, aesKey, encoded);
    const combined = new Uint8Array(salt.length + iv.length + ciphertext.byteLength);
    combined.set(salt, 0);
    combined.set(iv, salt.length);
    combined.set(new Uint8Array(ciphertext), salt.length + iv.length);
    return bufferToBase64(combined);
}

// Шифрование сообщения (возвращает base64 для ENC2: или полный токен ENC3:)
async function encryptMessage(peerPubKeyJwk, plaintext, contextStr = "") {
    const myPrivKey = await getPrivateKey();
    if (!myPrivKey) throw new Error("У вас нет ключей шифрования");
    return await _encryptWithPriv(myPrivKey, peerPubKeyJwk, plaintext, contextStr);
}

async function encryptDirectMessage(peerPubKeyJwk, plaintext, contextStr = "", username = null) {
    const meta = await getActiveKeyPairMeta(username);
    const myPrivKey = await getPrivateKey(meta ? meta.kid : null, username);
    if (!myPrivKey) throw new Error("У вас нет ключей шифрования");
    const rk = await getKeyId(peerPubKeyJwk);
    const sk = meta ? meta.kid : (await getKeyId(await getActivePubKeyStr(username)));
    const b64 = await _encryptWithPriv(myPrivKey, peerPubKeyJwk, plaintext, contextStr);
    return "ENC3:" + JSON.stringify({ sk, rk, d: b64 });
}

async function _decryptSinglePair(myPrivKey, peerPubKeyJwk, encryptedBase64, isV2 = false, contextStr = "") {
    const peerPubKey = await crypto.subtle.importKey(
        "jwk",
        typeof peerPubKeyJwk === "string" ? JSON.parse(peerPubKeyJwk) : peerPubKeyJwk,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        []
    );
    const combined = new Uint8Array(base64ToBuffer(encryptedBase64));

    if (isV2) {
        if (combined.length < 29) throw new Error("Повреждённый шифротекст");
        const salt = combined.slice(0, 16);
        const iv = combined.slice(16, 28);
        const ciphertext = combined.slice(28);
        const aesKey = await _deriveHkdfAesKey(myPrivKey, peerPubKey, salt, ["decrypt"]);
        const params = { name: "AES-GCM", iv: iv };
        const aad = _buildAad(contextStr);
        if (aad) params.additionalData = aad;
        const decrypted = await crypto.subtle.decrypt(params, aesKey, ciphertext);
        return new TextDecoder().decode(decrypted);
    }

    if (combined.length < 13) throw new Error("Повреждённый шифротекст");
    const sharedKey = await crypto.subtle.deriveKey(
        { name: "ECDH", public: peerPubKey },
        myPrivKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
    );
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, sharedKey, ciphertext);
    return new TextDecoder().decode(decrypted);
}

// Расшифровка сообщения (поддерживает одиночный ключ и связку ключей при ротации)
async function decryptMessage(peerPubKeyJwkOrList, encryptedBase64, isV2 = false, contextStr = "", preferredMyKid = null, preferredPeerKid = null) {
    const myPrivs = await getAllPrivateKeys();
    if (!myPrivs.length) throw new Error("У вас нет ключей шифрования");

    const peerCandidates = [];
    if (Array.isArray(peerPubKeyJwkOrList)) {
        peerCandidates.push(...peerPubKeyJwkOrList.filter(Boolean));
    } else if (peerPubKeyJwkOrList && typeof peerPubKeyJwkOrList === "object" && !peerPubKeyJwkOrList.kty) {
        if (preferredPeerKid && peerPubKeyJwkOrList[preferredPeerKid]) {
            peerCandidates.push(peerPubKeyJwkOrList[preferredPeerKid]);
        }
        for (const [k, v] of Object.entries(peerPubKeyJwkOrList)) {
            if (k !== preferredPeerKid && v && !peerCandidates.includes(v)) peerCandidates.push(v);
        }
    } else if (peerPubKeyJwkOrList) {
        peerCandidates.push(peerPubKeyJwkOrList);
    }

    if (!peerCandidates.length) throw new Error("Нет публичного ключа собеседника");

    const orderedPrivs = preferredMyKid
        ? [
              ...myPrivs.filter((x) => x.kid === preferredMyKid),
              ...myPrivs.filter((x) => x.kid !== preferredMyKid),
          ]
        : myPrivs;

    for (const myEntry of orderedPrivs) {
        for (const peerPub of peerCandidates) {
            try {
                return await _decryptSinglePair(myEntry.key, peerPub, encryptedBase64, isV2, contextStr);
            } catch (e) {}
        }
    }
    throw new Error("Ключ не подходит (возможно, ключи были сброшены)");
}

// Групповое E2EE (GENC1: сообщение шифруется случайным AES-256 ключом + хранит sk/rk для ротации)
async function encryptGroupMessage(memberPubKeysMap, plaintext, groupId, senderUsername) {
    const msgKey = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = _buildAad(`group:${groupId}:${senderUsername}`);
    const ct = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad },
        msgKey,
        new TextEncoder().encode(plaintext)
    );

    const rawKeyB64 = bufferToBase64(await crypto.subtle.exportKey("raw", msgKey));
    const wrappedKeys = {};
    const recipientKids = {};
    const wrapContext = `wrap:${groupId}`;
    const meta = await getActiveKeyPairMeta(senderUsername);
    const myPub = meta ? meta.pubStr : localStorage.getItem("catty_pub_key");
    for (const [uname, pubJwk] of Object.entries(memberPubKeysMap)) {
        if (!pubJwk || uname === senderUsername) continue;
        wrappedKeys[uname] = await encryptMessage(pubJwk, rawKeyB64, wrapContext);
        try {
            recipientKids[uname] = await getKeyId(pubJwk);
        } catch (e) {}
    }
    const selfPub = myPub || memberPubKeysMap[senderUsername];
    if (selfPub) {
        wrappedKeys[senderUsername] = await encryptMessage(selfPub, rawKeyB64, wrapContext);
        try {
            recipientKids[senderUsername] = await getKeyId(selfPub);
        } catch (e) {}
    }

    return "GENC1:" + JSON.stringify({
        iv: bufferToBase64(iv),
        ct: bufferToBase64(ct),
        sender: senderUsername,
        sk: meta ? meta.kid : undefined,
        rk: recipientKids,
        keys: wrappedKeys,
    });
}

async function decryptGroupMessage(senderPubKeys, myUsername, gencStr, groupId, expectedSender = null) {
    if (!gencStr || !gencStr.startsWith("GENC1:")) return gencStr;
    const payload = JSON.parse(gencStr.slice(6));
    if (expectedSender && payload.sender && payload.sender !== expectedSender) {
        throw new Error("Отправитель группового сообщения не совпадает");
    }
    const wrapped = payload.keys && payload.keys[myUsername];
    if (!wrapped) {
        throw new Error("Нет ключа для этого сообщения (возможно, вы вступили позже)");
    }
    const preferredMyKid = (payload.rk && payload.rk[myUsername]) || null;
    const preferredSenderKid = payload.sk || null;
    const rawKeyB64 = await decryptMessage(
        senderPubKeys,
        wrapped,
        true,
        `wrap:${groupId}`,
        preferredMyKid,
        preferredSenderKid
    );
    const msgKey = await crypto.subtle.importKey(
        "raw",
        base64ToBuffer(rawKeyB64),
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
    );
    const aad = _buildAad(`group:${groupId}:${payload.sender}`);
    const dec = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: new Uint8Array(base64ToBuffer(payload.iv)), additionalData: aad },
        msgKey,
        base64ToBuffer(payload.ct)
    );
    return new TextDecoder().decode(dec);
}

// Резервное копирование и восстановление всей связки ключей под паролем
async function exportKeyBackup(passphrase, username = null) {
    const u = _currentKeyUser(username);
    const ring = await loadKeyring(u);
    if (!ring || !ring.keys || ring.keys.length === 0) throw new Error("Ключи не найдены");
    if (!passphrase || passphrase.length < 4) throw new Error("Пароль минимум 4 символа");

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const baseKey = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    const iterations = 150000;
    const wrapKey = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"]
    );
    const payload = new TextEncoder().encode(JSON.stringify({ keyring: ring }));
    const enc = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapKey, payload);
    return JSON.stringify({
        v: 2,
        iter: iterations,
        salt: bufferToBase64(salt),
        iv: bufferToBase64(iv),
        data: bufferToBase64(enc),
    });
}

async function _validateBackupKeyEntry(entry) {
    if (!entry || typeof entry !== "object" || !entry.pub || !entry.priv) return null;
    const pub = typeof entry.pub === "string" ? JSON.parse(entry.pub) : entry.pub;
    const priv = typeof entry.priv === "string" ? JSON.parse(entry.priv) : entry.priv;
    if (!pub || pub.kty !== "EC" || pub.crv !== "P-256" || typeof pub.x !== "string" || typeof pub.y !== "string") {
        return null;
    }
    if (!priv || priv.kty !== "EC" || priv.crv !== "P-256" || typeof priv.d !== "string") {
        return null;
    }
    const realKid = await getKeyId(pub);
    if (entry.kid && entry.kid !== realKid) return null;
    return {
        kid: realKid,
        pub,
        priv,
        createdAt: Number(entry.createdAt || Date.now()),
    };
}

async function decryptKeyBackupPayload(backupText, passphrase) {
    const parsed = typeof backupText === "string" ? JSON.parse(backupText) : backupText;
    if (!parsed || (parsed.v !== 1 && parsed.v !== 2)) throw new Error("Неверный формат бэкапа");

    const salt = new Uint8Array(base64ToBuffer(parsed.salt));
    const iv = new Uint8Array(base64ToBuffer(parsed.iv));
    const data = new Uint8Array(base64ToBuffer(parsed.data));
    const rawIter = Number(parsed.iter || 150000);
    const iterations = (Number.isFinite(rawIter) && rawIter >= 10000 && rawIter <= 2000000) ? Math.floor(rawIter) : 150000;

    const baseKey = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    const wrapKey = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
    );
    const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, wrapKey, data);
    const decoded = JSON.parse(new TextDecoder().decode(dec));

    if (parsed.v === 2 && decoded.keyring && Array.isArray(decoded.keyring.keys) && decoded.keyring.keys.length > 0) {
        const validKeys = [];
        for (const item of decoded.keyring.keys) {
            try {
                const checked = await _validateBackupKeyEntry(item);
                if (checked) validKeys.push(checked);
            } catch (_e) {}
        }
        if (validKeys.length === 0) throw new Error("Ключи в бэкапе повреждены");
        const activeKid = validKeys.some((k) => k.kid === decoded.keyring.activeKid)
            ? decoded.keyring.activeKid
            : validKeys[0].kid;
        return {
            version: 2,
            activeKid,
            lastRotatedAt: Number(decoded.keyring.lastRotatedAt || validKeys[0].createdAt || Date.now()),
            keys: validKeys,
        };
    }
    if (decoded.priv && decoded.pub) {
        const checked = await _validateBackupKeyEntry({ priv: decoded.priv, pub: decoded.pub, createdAt: Date.now() });
        if (!checked) throw new Error("Ключи повреждены");
        return {
            version: 2,
            activeKid: checked.kid,
            lastRotatedAt: checked.createdAt,
            keys: [checked],
        };
    }
    throw new Error("Ключи повреждены");
}

async function importKeyBackup(backupText, passphrase, username = null) {
    const u = _currentKeyUser(username);
    const incomingRing = await decryptKeyBackupPayload(backupText, passphrase);
    const localRing = await loadKeyring(u);
    const merged = mergeKeyrings(localRing, incomingRing) || incomingRing;
    await saveKeyring(merged, u);
    const active = merged.keys.find((k) => k.kid === merged.activeKid) || merged.keys[0];
    return {
        pubStr: JSON.stringify(active.pub),
        hadLocalDiff: Boolean(localRing && Array.isArray(localRing.keys) && localRing.keys.some((lk) => !incomingRing.keys.some((ik) => ik.kid === lk.kid))),
    };
}

// --- ПОЛНОЕ E2EE ДЛЯ МЕДИА, ФАЙЛОВ И СТРУКТУРИРОВАННЫХ КОНВЕРТОВ ---
const CATTY_EF_MAGIC = "CATTYEF1";
const CATTY_EF_MAGIC_BYTES = [67, 65, 84, 84, 89, 69, 70, 49]; // "CATTYEF1"
const CATTY_EF_CHUNK_SIZE = 4 * 1024 * 1024; // 4 МБ

function _buildChunkIv(noncePrefix8, chunkIdx) {
    const iv = new Uint8Array(12);
    iv.set(noncePrefix8.subarray(0, 8), 0);
    const dv = new DataView(iv.buffer);
    dv.setUint32(8, chunkIdx >>> 0, false);
    return iv;
}

function _buildChunkAad(chunkIdx, isLast) {
    return new TextEncoder().encode(`${CATTY_EF_MAGIC}:${chunkIdx >>> 0}:${isLast ? 1 : 0}`);
}

function _u32beBytes(val) {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, val >>> 0, false);
    return buf;
}

function _bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
}

async function encryptFileToEncryptedBlob(fileOrBlob, onProgress = null, chunkSize = CATTY_EF_CHUNK_SIZE) {
    if (!fileOrBlob) throw new Error("Файл не выбран");
    const cs = Math.max(64 * 1024, Math.min(16 * 1024 * 1024, Number(chunkSize) || CATTY_EF_CHUNK_SIZE));
    const rawKey = crypto.getRandomValues(new Uint8Array(32));
    const noncePrefix = crypto.getRandomValues(new Uint8Array(8));
    const aesKey = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);

    const header = new Uint8Array(20);
    header.set(CATTY_EF_MAGIC_BYTES, 0);
    header.set(noncePrefix, 8);
    new DataView(header.buffer).setUint32(16, cs >>> 0, false);

    const parts = [header];
    const total = Number(fileOrBlob.size || 0);
    let offset = 0;
    let chunkIdx = 0;

    if (total === 0) {
        const iv = _buildChunkIv(noncePrefix, 0);
        const aad = _buildChunkAad(0, true);
        const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, new Uint8Array(0));
        parts.push(_u32beBytes(ct.byteLength), new Uint8Array(ct));
        if (typeof onProgress === "function") onProgress(0, 0);
    } else {
        while (offset < total) {
            const end = Math.min(total, offset + cs);
            const isLast = end >= total;
            const sliceBuf = await fileOrBlob.slice(offset, end).arrayBuffer();
            const iv = _buildChunkIv(noncePrefix, chunkIdx);
            const aad = _buildChunkAad(chunkIdx, isLast);
            const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, sliceBuf);
            parts.push(_u32beBytes(ct.byteLength), new Uint8Array(ct));
            offset = end;
            chunkIdx++;
            if (typeof onProgress === "function") onProgress(offset, total);
        }
    }

    return {
        blob: new Blob(parts, { type: "application/octet-stream" }),
        keyB64: bufferToBase64(rawKey.buffer),
        nonceB64: bufferToBase64(noncePrefix.buffer),
        chunkSize: cs,
    };
}

class _CattyByteStreamReader {
    constructor(reader) {
        this.reader = reader;
        this.chunks = [];
        this.totalBuffered = 0;
        this.done = false;
    }

    async _pump() {
        if (this.done) return false;
        const { value, done } = await this.reader.read();
        if (done) {
            this.done = true;
            return false;
        }
        if (value && value.byteLength > 0) {
            this.chunks.push(value instanceof Uint8Array ? value : new Uint8Array(value));
            this.totalBuffered += value.byteLength;
        }
        return true;
    }

    async readExact(n) {
        while (this.totalBuffered < n && !this.done) {
            await this._pump();
        }
        if (this.totalBuffered < n) return null;
        const out = new Uint8Array(n);
        let filled = 0;
        while (filled < n) {
            const head = this.chunks[0];
            const need = n - filled;
            if (head.byteLength <= need) {
                out.set(head, filled);
                filled += head.byteLength;
                this.totalBuffered -= head.byteLength;
                this.chunks.shift();
            } else {
                out.set(head.subarray(0, need), filled);
                this.chunks[0] = head.subarray(need);
                filled += need;
                this.totalBuffered -= need;
            }
        }
        return out;
    }

    async isEOF() {
        while (this.totalBuffered === 0 && !this.done) {
            await this._pump();
        }
        return this.totalBuffered === 0 && this.done;
    }
}

async function _decryptEncryptedStreamCore(resOrBuf, keyB64, nonceB64, expectedChunkSize = CATTY_EF_CHUNK_SIZE, onPlainChunk, onProgress = null) {
    if (!keyB64 || !nonceB64) throw new Error("Отсутствует ключ шифрования файла");
    const rawKey = new Uint8Array(base64ToBuffer(keyB64));
    const expectedNonce = new Uint8Array(base64ToBuffer(nonceB64));
    if (rawKey.length !== 32 || expectedNonce.length !== 8) {
        throw new Error("Некорректные параметры ключа файла");
    }
    const aesKey = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);

    let totalBytes = 0;
    let loadedBytes = 0;
    let lastProgressAt = 0;
    const emitProgress = (force = false) => {
        if (typeof onProgress !== "function") return;
        const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        if (!force && now - lastProgressAt < 110) return;
        lastProgressAt = now;
        try {
            onProgress(loadedBytes, totalBytes);
        } catch (e) {}
    };

    let streamReader = null;
    if (resOrBuf && typeof resOrBuf.body === "object" && resOrBuf.body && typeof resOrBuf.body.getReader === "function") {
        try {
            const cl = resOrBuf.headers && typeof resOrBuf.headers.get === "function" ? Number(resOrBuf.headers.get("Content-Length") || 0) : 0;
            if (Number.isFinite(cl) && cl > 0) totalBytes = cl;
        } catch (e) {}
        const rawReader = resOrBuf.body.getReader();
        streamReader = new _CattyByteStreamReader({
            async read() {
                const step = await rawReader.read();
                if (step && !step.done && step.value) {
                    loadedBytes += step.value.byteLength || 0;
                    emitProgress(false);
                }
                return step;
            },
        });
    } else {
        const ab = (resOrBuf && typeof resOrBuf.arrayBuffer === "function")
            ? await resOrBuf.arrayBuffer()
            : resOrBuf;
        const full = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
        totalBytes = full.byteLength;
        let readOnce = false;
        streamReader = new _CattyByteStreamReader({
            async read() {
                if (readOnce) return { value: undefined, done: true };
                readOnce = true;
                loadedBytes = full.byteLength;
                emitProgress(true);
                return { value: full, done: false };
            },
        });
    }

    const header = await streamReader.readExact(20);
    if (!header) throw new Error("Повреждённый заголовок зашифрованного файла");
    for (let i = 0; i < 8; i++) {
        if (header[i] !== CATTY_EF_MAGIC_BYTES[i]) {
            throw new Error("Неизвестный формат зашифрованного файла");
        }
    }
    const hdrNonce = header.subarray(8, 16);
    if (!_bytesEqual(hdrNonce, expectedNonce)) {
        throw new Error("Nonce файла не совпадает с ключом сообщения");
    }
    const hdrChunkSize = new DataView(header.buffer, header.byteOffset, 20).getUint32(16, false);
    if (hdrChunkSize < 1024 || (expectedChunkSize && hdrChunkSize !== Number(expectedChunkSize))) {
        throw new Error("Некорректный размер чанка файла");
    }

    let chunkIdx = 0;
    while (true) {
        const lenBytes = await streamReader.readExact(4);
        if (!lenBytes) {
            if (chunkIdx === 0) throw new Error("Пустой зашифрованный контейнер");
            break;
        }
        const ctLen = new DataView(lenBytes.buffer, lenBytes.byteOffset, 4).getUint32(0, false);
        if (ctLen < 16 || ctLen > hdrChunkSize + 1024) {
            throw new Error("Некорректный размер зашифрованного блока");
        }
        const ctBytes = await streamReader.readExact(ctLen);
        if (!ctBytes) throw new Error("Зашифрованный файл обрезан");

        const isLast = await streamReader.isEOF();
        const iv = _buildChunkIv(hdrNonce, chunkIdx);
        const aad = _buildChunkAad(chunkIdx, isLast);
        const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, ctBytes);
        if (pt.byteLength > 0 && typeof onPlainChunk === "function") {
            await onPlainChunk(new Uint8Array(pt));
        }
        emitProgress(true);
        chunkIdx++;
        if (isLast) break;
    }
    emitProgress(true);
}

async function decryptEncryptedStreamToBlob(resOrBuf, keyB64, nonceB64, expectedChunkSize = CATTY_EF_CHUNK_SIZE, mimeType = "application/octet-stream", onProgress = null) {
    const plainParts = [];
    await _decryptEncryptedStreamCore(
        resOrBuf,
        keyB64,
        nonceB64,
        expectedChunkSize,
        async (chunk) => { plainParts.push(chunk); },
        onProgress
    );
    return new Blob(plainParts, { type: mimeType || "application/octet-stream" });
}

async function decryptEncryptedStreamToWritable(resOrBuf, keyB64, nonceB64, expectedChunkSize = CATTY_EF_CHUNK_SIZE, writable, onProgress = null) {
    if (!writable || typeof writable.write !== "function") {
        throw new Error("Недоступен поток записи на диск");
    }
    await _decryptEncryptedStreamCore(
        resOrBuf,
        keyB64,
        nonceB64,
        expectedChunkSize,
        async (chunk) => { await writable.write(chunk); },
        onProgress
    );
    if (typeof writable.close === "function") {
        await writable.close();
    }
}

async function encryptAndUploadFileStreaming(fileOrBlob, opts = {}) {
    if (!fileOrBlob) throw new Error("Файл не выбран");
    const authHeadersObj = (opts && opts.headers) || {};
    const cs = Math.max(64 * 1024, Math.min(16 * 1024 * 1024, Number(opts.chunkSize) || CATTY_EF_CHUNK_SIZE));
    const netBatchTarget = Math.max(4 * 1024 * 1024, Math.min(24 * 1024 * 1024, Number(opts.netBatchBytes) || (16 * 1024 * 1024)));
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    const registerAbort = typeof opts.onRegisterAbort === "function" ? opts.onRegisterAbort : null;

    const totalPlain = Number(fileOrBlob.size || 0);
    const numChunks = totalPlain === 0 ? 1 : Math.ceil(totalPlain / cs);
    const totalEncEstimate = 20 + totalPlain + numChunks * (4 + 16);

    const rawKey = crypto.getRandomValues(new Uint8Array(32));
    const noncePrefix = crypto.getRandomValues(new Uint8Array(8));
    const aesKey = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);

    let aborted = false;
    let currentFetchCtrl = null;
    let uploadId = null;

    if (registerAbort) {
        registerAbort(() => {
            aborted = true;
            try { if (currentFetchCtrl) currentFetchCtrl.abort(); } catch (_e) {}
            if (uploadId) {
                fetch(`/upload/chunk/${encodeURIComponent(uploadId)}`, {
                    method: "DELETE",
                    headers: authHeadersObj,
                }).catch(() => {});
            }
        });
    }

    const initRes = await fetch("/upload/init", {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, authHeadersObj),
        body: JSON.stringify({
            orig_name: String(opts.uploadName || "blob.cenc"),
            total_size: totalEncEstimate,
        }),
    });
    if (!initRes.ok) {
        let msg = `HTTP ${initRes.status}`;
        try {
            const j = await initRes.json();
            if (j && j.detail) msg = j.detail;
        } catch (_e) {}
        throw new Error(msg);
    }
    const initData = await initRes.json();
    uploadId = initData.upload_id;
    let serverOffset = Number(initData.uploaded_bytes || 0);

    const startedAt = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    let plainDone = 0;

    const emitProgress = (uploadedSoFar) => {
        if (!onProgress) return;
        const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        const elapsed = Math.max(0.25, (now - startedAt) / 1000);
        const speedMBps = (uploadedSoFar / (1024 * 1024)) / elapsed;
        const denom = Math.max(1, totalEncEstimate);
        const pct = Math.min(99, Math.round((uploadedSoFar / denom) * 100));
        const remBytes = Math.max(0, totalEncEstimate - uploadedSoFar);
        const bps = uploadedSoFar / elapsed;
        const etaSec = bps > 1024 ? Math.ceil(remBytes / bps) : 0;
        onProgress({
            loaded: uploadedSoFar,
            total: totalEncEstimate,
            pct,
            speedMBps,
            etaSec,
            plainDone,
            totalPlain,
        });
    };

    const sendBatch = async (partsArray, batchByteLen) => {
        if (batchByteLen <= 0) return;
        const batchBlob = new Blob(partsArray, { type: "application/octet-stream" });
        const expectedOffset = serverOffset;
        let lastErr = null;
        for (let attempt = 0; attempt < 5; attempt++) {
            if (aborted) {
                const abErr = new Error("Загрузка отменена");
                abErr.isAborted = true;
                throw abErr;
            }
            currentFetchCtrl = new AbortController();
            try {
                const res = await fetch(`/upload/chunk/${encodeURIComponent(uploadId)}?offset=${expectedOffset}`, {
                    method: "PUT",
                    headers: Object.assign({ "Content-Type": "application/octet-stream" }, authHeadersObj),
                    body: batchBlob,
                    signal: currentFetchCtrl.signal,
                });
                currentFetchCtrl = null;
                if (res.ok) {
                    const j = await res.json();
                    serverOffset = Number(j.uploaded_bytes ?? (expectedOffset + batchByteLen));
                    emitProgress(serverOffset);
                    return;
                }
                if (res.status === 409) {
                    const srvOff = Number(res.headers.get("X-Uploaded-Bytes") || -1);
                    if (srvOff >= expectedOffset + batchByteLen) {
                        serverOffset = expectedOffset + batchByteLen;
                        emitProgress(serverOffset);
                        return;
                    }
                    if (srvOff > expectedOffset && srvOff < expectedOffset + batchByteLen) {
                        const tailStart = srvOff - expectedOffset;
                        const tailBlob = batchBlob.slice(tailStart);
                        currentFetchCtrl = new AbortController();
                        const retryRes = await fetch(`/upload/chunk/${encodeURIComponent(uploadId)}?offset=${srvOff}`, {
                            method: "PUT",
                            headers: Object.assign({ "Content-Type": "application/octet-stream" }, authHeadersObj),
                            body: tailBlob,
                            signal: currentFetchCtrl.signal,
                        });
                        currentFetchCtrl = null;
                        if (retryRes.ok) {
                            const rj = await retryRes.json();
                            serverOffset = Number(rj.uploaded_bytes ?? (expectedOffset + batchByteLen));
                            emitProgress(serverOffset);
                            return;
                        }
                    }
                }
                let detail = `HTTP ${res.status}`;
                try {
                    const errJ = await res.json();
                    if (errJ && errJ.detail) detail = errJ.detail;
                } catch (_e) {}
                if (res.status === 401 || res.status === 403 || res.status === 413 || res.status === 507) {
                    throw new Error(detail);
                }
                lastErr = new Error(detail);
            } catch (err) {
                currentFetchCtrl = null;
                if (aborted || (err && err.name === "AbortError")) {
                    const abErr = new Error("Загрузка отменена");
                    abErr.isAborted = true;
                    throw abErr;
                }
                lastErr = err;
                if (err && /места|размер|доступ|авториз/i.test(String(err.message || ""))) {
                    throw err;
                }
            }
            await new Promise((r) => setTimeout(r, Math.min(8000, 900 * (attempt + 1))));
        }
        throw lastErr || new Error("Сбой отправки фрагмента файла");
    };

    try {
        const header = new Uint8Array(20);
        header.set(CATTY_EF_MAGIC_BYTES, 0);
        header.set(noncePrefix, 8);
        new DataView(header.buffer).setUint32(16, cs >>> 0, false);

        let batchParts = [header];
        let batchBytes = header.byteLength;

        if (totalPlain === 0) {
            const iv = _buildChunkIv(noncePrefix, 0);
            const aad = _buildChunkAad(0, true);
            const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, new Uint8Array(0)));
            const lenB = _u32beBytes(ct.byteLength);
            batchParts.push(lenB, ct);
            batchBytes += 4 + ct.byteLength;
            await sendBatch(batchParts, batchBytes);
        } else {
            let offset = 0;
            let chunkIdx = 0;
            while (offset < totalPlain) {
                if (aborted) {
                    const abErr = new Error("Загрузка отменена");
                    abErr.isAborted = true;
                    throw abErr;
                }
                const end = Math.min(totalPlain, offset + cs);
                const isLast = end >= totalPlain;
                const sliceBuf = await fileOrBlob.slice(offset, end).arrayBuffer();
                const iv = _buildChunkIv(noncePrefix, chunkIdx);
                const aad = _buildChunkAad(chunkIdx, isLast);
                const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, aesKey, sliceBuf));
                const lenB = _u32beBytes(ct.byteLength);
                batchParts.push(lenB, ct);
                batchBytes += 4 + ct.byteLength;
                offset = end;
                plainDone = end;
                chunkIdx++;
                if (batchBytes >= netBatchTarget || isLast) {
                    const sendParts = batchParts;
                    const sendLen = batchBytes;
                    batchParts = [];
                    batchBytes = 0;
                    await sendBatch(sendParts, sendLen);
                }
            }
        }

        const finRes = await fetch(`/upload/finish/${encodeURIComponent(uploadId)}`, {
            method: "POST",
            headers: authHeadersObj,
        });
        if (!finRes.ok) {
            let msg = `HTTP ${finRes.status}`;
            try {
                const fj = await finRes.json();
                if (fj && fj.detail) msg = fj.detail;
            } catch (_e) {}
            throw new Error(msg);
        }
        const finData = await finRes.json();
        return {
            url: finData.url,
            name: finData.name,
            size: finData.size,
            keyB64: bufferToBase64(rawKey.buffer),
            nonceB64: bufferToBase64(noncePrefix.buffer),
            chunkSize: cs,
        };
    } catch (err) {
        if (uploadId) {
            fetch(`/upload/chunk/${encodeURIComponent(uploadId)}`, {
                method: "DELETE",
                headers: authHeadersObj,
            }).catch(() => {});
        }
        throw err;
    }
}

async function fetchResumableStream(url, headers = {}) {
    const firstHeaders = Object.assign({}, headers || {});
    const firstRes = await fetch(url, { headers: firstHeaders });
    if (!firstRes.ok) throw new Error(`HTTP ${firstRes.status}`);

    const totalLen = Number(firstRes.headers.get("Content-Length") || 0);
    const acceptRanges = (firstRes.headers.get("Accept-Ranges") || "").toLowerCase() === "bytes";
    if (!firstRes.body || typeof firstRes.body.getReader !== "function" || !acceptRanges || totalLen <= 0) {
        return firstRes;
    }

    let currentReader = firstRes.body.getReader();
    let offset = 0;
    let retries = 0;

    const stream = new ReadableStream({
        async pull(controller) {
            while (true) {
                try {
                    const { value, done } = await currentReader.read();
                    if (done) {
                        if (offset < totalLen && retries < 8) {
                            retries++;
                            await new Promise((r) => setTimeout(r, Math.min(5000, 700 * retries)));
                            const rHeaders = Object.assign({}, headers || {}, { Range: `bytes=${offset}-` });
                            const nextRes = await fetch(url, { headers: rHeaders });
                            const cr = nextRes.headers.get("Content-Range") || "";
                            if (nextRes.status !== 206 || (cr && !cr.startsWith(`bytes ${offset}-`))) {
                                throw new Error(`Сервер не поддержал докачку (HTTP ${nextRes.status})`);
                            }
                            currentReader = nextRes.body.getReader();
                            continue;
                        }
                        controller.close();
                        return;
                    }
                    if (value && value.byteLength > 0) {
                        offset += value.byteLength;
                        retries = 0;
                        controller.enqueue(value);
                        return;
                    }
                } catch (err) {
                    if (offset > 0 && offset < totalLen && retries < 8) {
                        retries++;
                        await new Promise((r) => setTimeout(r, Math.min(5000, 700 * retries)));
                        try {
                            const rHeaders = Object.assign({}, headers || {}, { Range: `bytes=${offset}-` });
                            const nextRes = await fetch(url, { headers: rHeaders });
                            const cr = nextRes.headers.get("Content-Range") || "";
                            if (nextRes.status !== 206 || (cr && !cr.startsWith(`bytes ${offset}-`))) {
                                throw new Error(`Сервер не поддержал докачку (HTTP ${nextRes.status})`);
                            }
                            currentReader = nextRes.body.getReader();
                            continue;
                        } catch (_reErr) {}
                    }
                    controller.error(err);
                    return;
                }
            }
        },
        cancel(reason) {
            try { return currentReader.cancel(reason); } catch (_e) {}
        },
    });

    return {
        ok: true,
        status: firstRes.status,
        headers: firstRes.headers,
        body: stream,
    };
}

function packE2eeEnvelope(type, body = {}, meta = {}) {
    const base = { __catty_e2ee: 1, t: String(type || "text") };
    if (meta && typeof meta === "object") {
        if (meta.minVer) base.min_ver = String(meta.minVer);
        if (meta.label) base.label = String(meta.label);
    }
    return JSON.stringify(Object.assign(base, body || {}));
}

function unpackE2eeEnvelope(rawPlain) {
    if (typeof rawPlain !== "string" || !rawPlain.startsWith("{")) return null;
    try {
        const obj = JSON.parse(rawPlain);
        if (obj && typeof obj.__catty_e2ee === "number" && obj.__catty_e2ee >= 1 && typeof obj.t === "string") {
            return obj;
        }
    } catch (e) {}
    return null;
}

function cattyWrapE2eeFileEnvelope(urlsArray, encryptedPayload) {
    const cleanUrls = Array.isArray(urlsArray) ? urlsArray.filter((u) => typeof u === "string" && u) : [];
    return "E2EEFILE:" + JSON.stringify({ u: cleanUrls, e: String(encryptedPayload || "") });
}

function cattyParseE2eeFileEnvelope(rawText) {
    if (typeof rawText !== "string" || !rawText.startsWith("E2EEFILE:")) return null;
    try {
        const obj = JSON.parse(rawText.slice(9));
        if (obj && typeof obj.e === "string") {
            return {
                u: Array.isArray(obj.u) ? obj.u : [],
                e: obj.e,
            };
        }
    } catch (e) {}
    return null;
}

