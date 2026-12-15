'use strict';
// Interface en mémoire seulement : aucune lecture ni écriture, aucun réseau.
const byId = id => document.getElementById(id);
const closed = byId('app-closed'), open = byId('app-open');
const guard = byId('guard-status'), result = byId('result');
const accounts = byId('accounts'), settings = byId('settings');
let appOpen = false;
function resetResult() {
  result.className = 'result';
  result.textContent = 'Choisis tes options, puis lance la simulation.';
}
function update() {
  closed.setAttribute('aria-pressed', String(!appOpen));
  open.setAttribute('aria-pressed', String(appOpen));
  guard.classList.toggle('blocked', appOpen);
  guard.replaceChildren();
  const icon = document.createElement('span'); icon.className = 'status-symbol'; icon.textContent = appOpen ? '!' : '✓';
  const content = document.createElement('div');
  const title = document.createElement('strong'); title.textContent = appOpen ? 'Préparation fictive bloquée' : 'Contrôle fictif favorable';
  const description = document.createElement('p'); description.textContent = appOpen ? 'Dans cette simulation, BOITIER est ouvert. Ferme l’application fictive pour continuer.' : 'Dans cette simulation, la préparation peut continuer.';
  content.append(title, description); guard.append(icon, content);
  byId('summary-accounts').textContent = accounts.checked ? '27 fictifs' : 'Non inclus';
  byId('summary-settings').textContent = settings.checked ? 'Inclus' : 'Non inclus';
  byId('summary-destination').textContent = document.querySelector('input[name="destination"]:checked').value === 'drive' ? 'Google Drive envisagé' : 'Cet ordinateur';
}
closed.addEventListener('click', () => { appOpen = false; update(); resetResult(); });
open.addEventListener('click', () => { appOpen = true; update(); resetResult(); });
for (const element of document.querySelectorAll('input')) element.addEventListener('change', () => { update(); resetResult(); });
byId('simulate').addEventListener('click', () => {
  if (appOpen) { result.className = 'result warning'; result.textContent = 'Simulation arrêtée : l’application fictive est ouverte. Aucun contrôle réel n’a été effectué.'; }
  else if (!accounts.checked && !settings.checked) { result.className = 'result warning'; result.textContent = 'Sélectionne au moins un élément pour continuer la simulation.'; }
  else { result.className = 'result success'; result.textContent = 'Simulation terminée. Aucun fichier créé, aucun compte consulté et aucun envoi effectué.'; }
});
