(function () {
  'use strict';

  // Theme toggle (shared key with the leaderboard and blog)
  var themeBtn = document.querySelector('.theme');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('cb2-theme', next); } catch (e) {}
    });
  }

  // Free consumer email domains blocked on the hosted/private eval track
  var FREE_DOMAINS = new Set([
    'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com',
    'hotmail.com', 'outlook.com', 'live.com', 'msn.com',
    'icloud.com', 'me.com', 'mac.com',
    'proton.me', 'protonmail.com', 'pm.me',
    'aol.com', 'mail.com', 'gmx.com', 'gmx.net', 'yandex.com', 'zoho.com',
    'fastmail.com', 'tutanota.com', 'tuta.io', 'hey.com'
  ]);

  var form = document.getElementById('eval-form');
  if (!form) return;

  var emailInput = document.getElementById('email');
  var emailError = document.getElementById('email-error');
  var statusBox = document.getElementById('form-status');
  var submitBtn = document.getElementById('submit-btn');

  function getDomain(email) {
    var parts = String(email || '').trim().toLowerCase().split('@');
    return parts.length === 2 ? parts[1] : '';
  }

  function validateWorkEmail() {
    var val = emailInput.value.trim();
    if (!val) {
      emailInput.setAttribute('aria-invalid', 'false');
      emailError.hidden = true;
      emailError.textContent = '';
      return true;
    }
    var domain = getDomain(val);
    if (!domain || domain.indexOf('.') === -1) {
      emailInput.setAttribute('aria-invalid', 'true');
      emailError.hidden = false;
      emailError.textContent = 'Enter a valid .edu or organization email address.';
      return false;
    }
    if (FREE_DOMAINS.has(domain)) {
      emailInput.setAttribute('aria-invalid', 'true');
      emailError.hidden = false;
      emailError.innerHTML =
        'Hosted and private evaluations require a <code>.edu</code> or work email. ' +
        'For public open-weight models from a personal email, use the ' +
        '<a href="#open-nomination">open-weight GitHub nomination</a> track instead.';
      return false;
    }
    emailInput.setAttribute('aria-invalid', 'false');
    emailError.hidden = true;
    emailError.textContent = '';
    return true;
  }

  emailInput.addEventListener('blur', validateWorkEmail);
  emailInput.addEventListener('input', function () {
    if (emailInput.getAttribute('aria-invalid') === 'true') validateWorkEmail();
  });

  function buildSummary(fd) {
    return [
      'ConvictionBench v0.1 Evaluation Request',
      '---------------------------------------',
      'Email: ' + (fd.get('email') || ''),
      'Name: ' + (fd.get('name') || ''),
      'Organization / Lab: ' + (fd.get('organization') || ''),
      'Model / Checkpoint / Endpoint: ' + (fd.get('model') || ''),
      'Evaluation track: ' + (fd.get('track') || ''),
      'Publication preference: ' + (fd.get('publication') || ''),
      'Notes: ' + (fd.get('notes') || '(none)')
    ].join('\n');
  }

  function showStatus(kind, html) {
    statusBox.className = 'form-status ' + kind;
    statusBox.innerHTML = html;
    statusBox.hidden = false;
    statusBox.focus();
  }

  function buildMailtoUrl(fd) {
    var model = String(fd.get('model') || 'Model').trim();
    var subject = 'ConvictionBench eval request: ' + model;
    var body = buildSummary(fd);
    return 'mailto:inquiries@laplaceresearch.org?subject=' +
      encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    statusBox.hidden = true;

    if (!form.reportValidity()) return;
    if (!validateWorkEmail()) {
      emailInput.focus();
      return;
    }

    var fd = new FormData(form);
    var action = (form.getAttribute('action') || '').trim();
    var isPlaceholder = !action || action.indexOf('REPLACE_WITH_FORMSPREE_ID') !== -1;

    if (isPlaceholder) {
      var mailto = buildMailtoUrl(fd);
      var summary = buildSummary(fd);
      showStatus(
        'ok',
        '<strong>Request ready to send.</strong> Your details passed validation. ' +
        'Click below to send them to <code>inquiries@laplaceresearch.org</code>, or copy the formatted request.' +
        '<div class="status-actions">' +
        '<a class="primary-button" href="' + mailto + '">Open in email client</a>' +
        '<button type="button" class="outline-button" id="copy-req-btn">Copy request</button>' +
        '</div>'
      );
      var copyBtn = document.getElementById('copy-req-btn');
      if (copyBtn) {
        copyBtn.addEventListener('click', function () {
          navigator.clipboard.writeText(summary).then(function () {
            copyBtn.textContent = 'Copied';
            setTimeout(function () { copyBtn.textContent = 'Copy request'; }, 1500);
          });
        });
      }
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting…';

    fetch(action, {
      method: 'POST',
      body: fd,
      headers: { 'Accept': 'application/json' }
    }).then(function (res) {
      if (res.ok) {
        form.reset();
        showStatus(
          'ok',
          '<strong>Evaluation request received.</strong> We review requests at ' +
          '<code>inquiries@laplaceresearch.org</code> and will follow up with protocol details and scheduling.'
        );
      } else {
        return res.json().catch(function () { return {}; }).then(function (data) {
          var msg = (data && data.errors && data.errors.length)
            ? data.errors.map(function (x) { return x.message; }).join(' ')
            : 'The form service returned an error.';
          var mailto = buildMailtoUrl(fd);
          showStatus(
            'err',
            '<strong>Could not submit automatically:</strong> ' + msg +
            '<div class="status-actions">' +
            '<a class="outline-button" href="' + mailto + '">Send via email instead</a>' +
            '</div>'
          );
        });
      }
    }).catch(function () {
      var mailto = buildMailtoUrl(fd);
      showStatus(
        'err',
        '<strong>Network error while submitting.</strong> You can send the pre-filled request directly by email.' +
        '<div class="status-actions">' +
        '<a class="outline-button" href="' + mailto + '">Send via email instead</a>' +
        '</div>'
      );
    }).finally(function () {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Request evaluation';
    });
  });
})();
