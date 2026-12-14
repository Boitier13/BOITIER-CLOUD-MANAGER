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
  } catch { result.textContent = 'La création de l’essai a échoué.'; }
});
document.getElementById('verify').addEventListener('click', async () => {
  try {
    const checked = await window.fictif.verify(key.value.trim(), archive.value.trim());
    result.textContent = checked.ok ? `${checked.count} comptes fictifs vérifiés. Aucun compte réel n’a été restauré.` : 'Clé incorrecte ou sauvegarde fictive invalide.';
  } catch { result.textContent = 'Impossible de vérifier cet essai.'; }
});
