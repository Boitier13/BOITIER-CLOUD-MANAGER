'use strict';
const key = document.getElementById('key');
const result = document.getElementById('result');
const toggleKey = document.getElementById('toggle-key');
const saveResult = document.getElementById('save-result');
const readResult = document.getElementById('read-result');
const reconstructionResult = document.getElementById('reconstruction-result');
const closed = document.getElementById('app-closed');
const open = document.getElementById('app-open');
const guard = document.getElementById('guard-status');
const actions = ['create', 'verify', 'save-file', 'read-file', 'reconstruct-file'].map(id => document.getElementById(id));
let archive = null;
let appOpen = false;
let busy = false;
function update() {
  closed.setAttribute('aria-pressed', String(!appOpen));
  open.setAttribute('aria-pressed', String(appOpen));
  closed.disabled = busy; open.disabled = busy;
  actions.forEach(button => { button.disabled = busy || appOpen; });
  guard.classList.toggle('blocked', appOpen);
  guard.replaceChildren();
  const icon = document.createElement('span'); icon.className = 'status-symbol'; icon.textContent = appOpen ? '!' : '✓';
  const content = document.createElement('div');
  const title = document.createElement('strong'); title.textContent = appOpen ? 'Essai fictif mis en pause' : 'Contrôle fictif favorable';
  const description = document.createElement('p'); description.textContent = appOpen ? 'Dans cette simulation, choisis « fermé » pour continuer. Aucun état réel n’a été vérifié.' : 'Dans cette simulation, l’essai peut continuer. Aucun état réel n’a été vérifié.';
  content.append(title, description); guard.append(icon, content);
}
function message(element, text, type = '') { element.textContent = text; element.className = `feedback ${type}`; }
async function run(action) {
  if (busy || appOpen) return;
  busy = true; update();
  try { await action(); } finally { busy = false; update(); }
}
function setKeyVisible(visible) {
  key.type = visible ? 'text' : 'password';
  toggleKey.textContent = visible ? 'Masquer la clé' : 'Afficher la clé';
  toggleKey.setAttribute('aria-pressed', String(visible));
}
toggleKey.addEventListener('click', () => setKeyVisible(key.type === 'password'));
key.addEventListener('input', () => { message(result, ''); message(readResult, ''); message(reconstructionResult, ''); });
closed.addEventListener('click', () => { if (!busy) { appOpen = false; update(); } });
open.addEventListener('click', () => { if (!busy) { appOpen = true; update(); } });
document.getElementById('create').addEventListener('click', () => void run(async () => {
  try {
    const demo = await window.fictif.create();
    setKeyVisible(false);
    key.value = demo.key; archive = demo.archive;
    message(result, 'Essai chiffré créé en mémoire depuis quatre coffres fictifs : 27 comptes et 4 favoris inventés. Aucun fichier de sauvegarde enregistré par cette action.', 'success');
    message(saveResult, ''); message(readResult, ''); message(reconstructionResult, '');
  } catch { message(result, 'Création de l’essai fictif impossible : chiffrement local ou dossier temporaire indisponible.', 'error'); }
}));
document.getElementById('verify').addEventListener('click', () => void run(async () => {
  if (!archive || !key.value.trim()) { message(result, 'Crée d’abord un essai et conserve sa clé fictive.', 'error'); return; }
  try {
    const checked = await window.fictif.verify(key.value.trim(), archive);
    message(result, checked.ok ? `${checked.count} comptes fictifs vérifiés en mémoire ; ${checked.favoritesCount} favoris fictifs vérifiés. Aucun compte réel restauré.` : 'Clé incorrecte ou sauvegarde fictive invalide.', checked.ok ? 'success' : 'error');
  } catch { message(result, 'Impossible de vérifier cet essai fictif.', 'error'); }
}));
document.getElementById('save-file').addEventListener('click', () => void run(async () => {
  if (!archive || !key.value.trim()) { message(saveResult, 'Crée d’abord un essai et conserve sa clé fictive.', 'error'); return; }
  try {
    const answer = await window.fictif.saveFile(key.value.trim(), archive);
    if (answer.status === 'cancelled') message(saveResult, 'Enregistrement annulé.');
    else if (answer.status === 'saved') { message(result, ''); message(saveResult, `Fichier fictif enregistré et relu : ${answer.name}`, 'success'); }
    else message(saveResult, 'Enregistrement impossible. Aucun fichier existant remplacé ; un fichier de test incomplet peut rester dans le dossier choisi.', 'error');
  } catch { message(saveResult, 'Enregistrement impossible. Aucun fichier existant remplacé ; un fichier de test incomplet peut rester dans le dossier choisi.', 'error'); }
}));
document.getElementById('read-file').addEventListener('click', () => void run(async () => {
  if (!key.value.trim()) { message(readResult, 'Indique d’abord la clé fictive correspondante.', 'error'); return; }
  try {
    const answer = await window.fictif.readFile(key.value.trim());
    if (answer.status === 'cancelled') message(readResult, 'Lecture annulée.');
    else if (answer.status === 'verified') message(readResult, `${answer.count} comptes fictifs relus depuis le fichier ; ${answer.favoritesCount} favoris fictifs ${answer.favoritesCount === 0 ? "(ancien fichier sans favoris)" : "vérifiés"}. Aucun compte réel restauré.`, 'success');
    else message(readResult, 'Clé fictive incorrecte ou fichier de test invalide ou inaccessible.', 'error');
  } catch { message(readResult, 'Lecture du fichier fictif impossible.', 'error'); }
}));
document.getElementById('reconstruct-file').addEventListener('click', () => void run(async () => {
  if (!key.value.trim()) { message(reconstructionResult, 'Indique d’abord la clé fictive correspondante.', 'error'); return; }
  try {
    message(reconstructionResult, 'Choisis le fichier fictif à vérifier.');
    const answer = await window.fictif.reconstructFile(key.value.trim());
    if (answer.status === 'cancelled') message(reconstructionResult, 'Reconstitution fictive annulée.');
    else if (answer.status === 'unsupported') message(reconstructionResult, 'Ancien fichier fictif : sa lecture reste possible, mais il ne contient pas les quatre coffres de cet essai.', 'error');
    else if (answer.status === 'invalid') message(reconstructionResult, 'Clé fictive incorrecte ou fichier de test invalide ou inaccessible.', 'error');
    else if (answer.status === 'unavailable') message(reconstructionResult, 'Chiffrement local indisponible : essai fictif non réalisé.', 'error');
    else if (answer.status === 'reconstructed') message(reconstructionResult, `${answer.vaultCount} coffres et ${answer.count} comptes fictifs reconstitués et vérifiés ; ${answer.favoritesCount} favoris et les réglages fictifs vérifiés en mémoire. Aucun compte réel restauré.`, 'success');
    else message(reconstructionResult, 'Reconstitution fictive impossible. Un dossier temporaire de test peut subsister.', 'error');
  } catch { message(reconstructionResult, 'Reconstitution fictive impossible. Un dossier temporaire de test peut subsister.', 'error'); }
}));
update();
