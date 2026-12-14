'use strict';
const key = document.getElementById('key');
const archive = document.getElementById('archive');
const result = document.getElementById('result');
document.getElementById('create').addEventListener('click', async () => {
  try {
    const demo = await window.fictif.create();
    key.value = demo.key;
    archive.value = demo.archive;
    result.textContent = 'Essai créé : aucune donnée réelle n’a été utilisée.';
    document.getElementById('save-result').textContent = '';
    document.getElementById('read-result').textContent = '';
  } catch { result.textContent = 'La création de l’essai a échoué.'; }
});
document.getElementById('verify').addEventListener('click', async () => {
  try {
    const checked = await window.fictif.verify(key.value.trim(), archive.value.trim());
    result.textContent = checked.ok ? `${checked.count} comptes fictifs vérifiés. Aucun compte réel n’a été restauré.` : 'Clé incorrecte ou sauvegarde fictive invalide.';
  } catch { result.textContent = 'Impossible de vérifier cet essai.'; }
});

const saveResult = document.getElementById('save-result');
const readResult = document.getElementById('read-result');
document.getElementById('save-file').addEventListener('click', async () => {
  if (!key.value.trim() || !archive.value.trim()) { saveResult.textContent = 'Crée d’abord une sauvegarde fictive.'; return; }
  try {
    const answer = await window.fictif.saveFile(key.value.trim(), archive.value.trim());
    if (answer.status === 'cancelled') saveResult.textContent = 'Enregistrement annulé.';
    else if (answer.status === 'saved') saveResult.textContent = `Fichier fictif enregistré et relu : ${answer.name}`;
    else saveResult.textContent = 'Enregistrement impossible. Aucun fichier existant n’a été remplacé ; un fichier de test incomplet peut être resté dans le dossier choisi.';
  } catch { saveResult.textContent = 'Enregistrement impossible. Aucun fichier existant n’a été remplacé ; un fichier de test incomplet peut être resté dans le dossier choisi.'; }
});
document.getElementById('read-file').addEventListener('click', async () => {
  if (!key.value.trim()) { readResult.textContent = 'Indique d’abord la clé fictive correspondante.'; return; }
  try {
    const answer = await window.fictif.readFile(key.value.trim());
    if (answer.status === 'cancelled') readResult.textContent = 'Lecture annulée.';
    else if (answer.status === 'verified') readResult.textContent = `${answer.count} comptes fictifs relus depuis le fichier. Aucun compte réel n’a été restauré.`;
    else readResult.textContent = 'Clé fictive incorrecte ou fichier de test invalide ou inaccessible.';
  } catch { readResult.textContent = 'Lecture du fichier fictif impossible.'; }
});
