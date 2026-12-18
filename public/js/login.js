/**
 * Login page form validation, submission, and quick demo account sign-in.
 */

document.addEventListener('DOMContentLoaded', () => {
  initLoginTopBar();

  const form = document.getElementById('login-form');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const errorBox = document.getElementById('login-error');

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  function clearError() {
    errorBox.textContent = '';
    errorBox.classList.add('hidden');
  }

  async function performLogin(email, password) {
    clearError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      showError('Please enter your email address.');
      return;
    }
    if (!trimmedEmail.includes('@')) {
      showError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      showError('Please enter your password.');
      return;
    }

    try {
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: trimmedEmail, password })
      });

      const data = await res.json();
      if (!res.ok) {
        showError(data.error || 'Login failed. Please check your credentials.');
        return;
      }

      saveSession(data.token, data.user);
      window.location.href = data.redirectTo || '/courses.html';
    } catch {
      showError('Could not reach the server. Please try again.');
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    performLogin(emailInput.value, passwordInput.value);
  });

  document.querySelectorAll('.demo-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const email = btn.getAttribute('data-email') || '';
      const password = btn.getAttribute('data-password') || '';
      emailInput.value = email;
      passwordInput.value = password;
      performLogin(email, password);
    });
  });
});
