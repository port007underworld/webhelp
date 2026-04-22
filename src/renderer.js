const form = document.getElementById('open-form');
const input = document.getElementById('url-input');
const status = document.getElementById('status');

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('error', isError);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  setStatus('Opening viewer...');

  const result = await window.protectedBrowser.openUrl(input.value);

  if (!result.ok) {
    setStatus(result.reason || 'Unable to open URL.', true);
    return;
  }

  setStatus(result.message || `Opened: ${result.url}`);
});
