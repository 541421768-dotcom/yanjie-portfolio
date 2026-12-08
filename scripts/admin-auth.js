import { acceptInvite, getUser, login, logout, recoverPassword, refreshSession, requestPasswordRecovery } from '@netlify/identity';

const form = document.querySelector('#owner-login');
const signout = document.querySelector('#admin-signout');

if (signout) {
  void getUser();
  signout.onclick = async () => {
    signout.disabled = true;
    try {
      await logout();
      location.replace('/admin');
    } catch {
      signout.disabled = false;
      signout.textContent = '退出失败，请重试';
    }
  };
}

if (form) {
  const fields = document.querySelector('#owner-fields');
  const email = document.querySelector('#owner-email');
  const password = document.querySelector('#owner-password');
  const status = document.querySelector('#owner-status');
  const recovery = document.querySelector('#owner-recover');
  const hash = new URLSearchParams(location.hash.slice(1));
  const inviteToken = hash.get('invite_token');
  const recoveryToken = hash.get('recovery_token');
  if (inviteToken || recoveryToken) {
    history.replaceState(null, '', '/admin');
    document.querySelector('#owner-email-field').hidden = true;
    email.required = false;
    recovery.hidden = true;
    password.autocomplete = 'new-password';
    password.minLength = 12;
    document.querySelector('#owner-submit').textContent = '设置密码';
  }
  fields.disabled = false;

  const enterAdmin = async () => {
    const response = await fetch('/api/portfolio?admin=1', { cache: 'no-store' });
    if (!response.ok) {
      if (response.status === 403) await logout();
      throw Error('Owner access not available');
    }
    location.replace('/admin');
  };

  form.onsubmit = async event => {
    event.preventDefault();
    fields.disabled = true;
    status.textContent = '请稍候…';
    try {
      if (inviteToken) await acceptInvite(inviteToken, password.value);
      else if (recoveryToken) await recoverPassword(recoveryToken, password.value);
      else await login(email.value.trim(), password.value);
      await enterAdmin();
    } catch {
      status.textContent = '无法登录。请确认账户已验证、已获得所有者权限，并检查密码。';
      fields.disabled = false;
    } finally {
      password.value = '';
    }
  };

  recovery.onclick = async () => {
    if (!email.reportValidity()) return;
    fields.disabled = true;
    try {
      await requestPasswordRecovery(email.value.trim()).catch(() => {});
    } finally {
      status.textContent = '如果此账户已配置，请检查邮箱中的密码重置链接。';
      fields.disabled = false;
    }
  };

  if (!inviteToken && !recoveryToken && document.cookie.includes('nf_refresh=')) {
    void refreshSession().then(token => token && enterAdmin()).catch(() => {});
  }
}

if (!form && !signout && /(?:^#|&)(?:invite_token|recovery_token)=/.test(location.hash)) {
  location.replace(`/admin${location.hash}`);
}
