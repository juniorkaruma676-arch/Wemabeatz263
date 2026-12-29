const SITE_FALLBACK = 'https://wemabeatz263.pages.dev';
const SOCIALS = {
  youtube: 'https://www.youtube.com/@Prod.Wemabeatz263',
  instagram: 'https://instagram.com/prod.wemabeatz',
  tiktok: 'https://tiktok.com/@prod.wemabeatz',
  beatstars: 'https://www.beatstars.com/Prodby_Wema',
  support: 'mailto:wemabeatz263@gmail.com'
};

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

function siteUrl(env) {
  const configured = String(env.SITE_URL || SITE_FALLBACK).replace(/\/$/, '');
  const url = new URL(configured);
  if (url.protocol !== 'https:' || url.hostname !== 'wemabeatz263.pages.dev') {
    throw new Error('SITE_URL must be the verified WEMABEATZ production HTTPS origin.');
  }
  return url.origin;
}

function button(url, label) {
  return '<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:26px 0 8px"><tr><td bgcolor="#d4af37" style="border-radius:8px"><a href="' + escapeHtml(url) + '" style="display:inline-block;padding:14px 24px;font-family:Arial,sans-serif;font-size:14px;font-weight:700;color:#0d0d0f;text-decoration:none">' + escapeHtml(label) + '</a></td></tr></table>';
}

function frame(title, preheader, body, env) {
  const origin = siteUrl(env);
  const brand = '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:26px 28px;background:#0d0d0f;border-bottom:1px solid #3f3519"><span style="font-family:Arial,sans-serif;font-size:21px;font-weight:900;letter-spacing:3px;color:#f7f2e5">WEMA<span style="color:#d4af37">BEATZ</span>263</span><div style="margin-top:6px;font-family:Arial,sans-serif;font-size:10px;letter-spacing:2px;color:#c7b77d">BEATS THAT HIT DIFFERENT</div></td></tr></table>';
  const footer = '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:22px 28px;border-top:1px solid #3f3519;font-family:Arial,sans-serif;font-size:12px;line-height:1.8;color:#a9a39a">Connecting Zimbabwean creativity with Jamaican energy.<br>Born and bred in Mhangura. Producing since 2019.<br><a href="' + origin + '" style="color:#d4af37">Website</a> &nbsp;·&nbsp; <a href="' + SOCIALS.youtube + '" style="color:#d4af37">YouTube</a> &nbsp;·&nbsp; <a href="' + SOCIALS.instagram + '" style="color:#d4af37">Instagram</a> &nbsp;·&nbsp; <a href="' + SOCIALS.tiktok + '" style="color:#d4af37">TikTok</a> &nbsp;·&nbsp; <a href="' + SOCIALS.beatstars + '" style="color:#d4af37">BeatStars</a><br><a href="' + SOCIALS.support + '" style="color:#d4af37">wemabeatz263@gmail.com</a></td></tr></table>';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeHtml(title) + '</title></head><body style="margin:0;padding:0;background:#09090a"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">' + escapeHtml(preheader) + '</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#09090a"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#151515;border:1px solid #473b1d;border-radius:12px;overflow:hidden">' + brand + '<tr><td style="padding:32px 28px;font-family:Arial,sans-serif;color:#f6f1e5"><h1 style="margin:0 0 18px;font-size:25px;line-height:1.25;color:#f6f1e5">' + escapeHtml(title) + '</h1>' + body + '</td></tr>' + footer + '</table></td></tr></table></body></html>';
  return html;
}

function textLink(url, label) {
  return label + ': ' + url;
}

export function verificationEmail(env, user, token) {
  const url = siteUrl(env) + '/api/auth/verify?token=' + encodeURIComponent(token);
  const html = frame('Welcome to WemaBeatz263', 'Confirm your email address to activate your account.', '<p style="font-size:15px;line-height:1.7;color:#d8d2c5">Hi ' + escapeHtml(user.full_name) + ', your WemaBeatz account is ready. Confirm your email address to secure your account and access your artist portal.</p>' + button(url, 'Verify email address') + '<p style="font-size:12px;line-height:1.6;color:#aaa39a">This link expires in 24 hours. If you did not create this account, you can ignore this email.</p>', env);
  return { subject: 'Welcome to WemaBeatz263 — verify your email', html, text: 'Welcome to WemaBeatz263, ' + user.full_name + '. Confirm your email: ' + url + '. This link expires in 24 hours. ' + textLink(SOCIALS.support, 'Support') };
}

export function passwordResetEmail(env, user, token) {
  const url = siteUrl(env) + '/reset-password?token=' + encodeURIComponent(token);
  const html = frame('Reset your password', 'A secure password reset was requested for your WemaBeatz account.', '<p style="font-size:15px;line-height:1.7;color:#d8d2c5">Hi ' + escapeHtml(user.full_name) + ', use the secure button below to choose a new password. Your other active sessions will be signed out when the change is saved.</p>' + button(url, 'Set a new password') + '<p style="font-size:12px;line-height:1.6;color:#aaa39a">This link expires in one hour. Ignore this message if you did not request a reset.</p>', env);
  return { subject: 'WemaBeatz263 password reset', html, text: 'Reset your WemaBeatz263 password: ' + url + '. This link expires in one hour.' };
}

export function orderReceivedEmail(env, order) {
  const items = (order.items || []).map(item => '- ' + item.title + ' — ' + item.licence_name).join('\n');
  const htmlItems = (order.items || []).map(item => '<tr><td style="padding:8px 0;border-bottom:1px solid #37302a;color:#e9e2d4">' + escapeHtml(item.title) + '</td><td style="padding:8px 0;border-bottom:1px solid #37302a;text-align:right;color:#d4af37">' + escapeHtml(item.licence_name) + '</td></tr>').join('');
  const amount = '$' + (Number(order.total_cents || 0) / 100).toFixed(2);
  const html = frame('Order received — awaiting approval', 'Your payment details are awaiting manual review.', '<p style="color:#d8d2c5;line-height:1.7">We have received the payment details for order <strong>' + escapeHtml(order.order_code) + '</strong>.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><th align="left" style="color:#bfb49c">Beat</th><th align="right" style="color:#bfb49c">Licence</th></tr>' + htmlItems + '</table><p style="color:#d8d2c5;line-height:1.7">Payment method: <strong>' + escapeHtml(order.payment_method) + '</strong><br>Reference: <strong>' + escapeHtml(order.customer_reference) + '</strong><br>Amount: <strong>' + amount + '</strong></p>' + button(siteUrl(env) + '/account', 'View your account'), env);
  return { subject: 'WemaBeatz263 order ' + order.order_code + ' received', html, text: 'Order ' + order.order_code + ' received.\n' + items + '\nPayment method: ' + order.payment_method + '\nReference: ' + order.customer_reference + '\nAmount: ' + amount + '\n' + siteUrl(env) + '/account' };
}

export function paymentApprovedEmail(env, order) {
  const receipt = siteUrl(env) + '/account#inbox';
  const html = frame('Payment approved — your documents are ready', 'Your order has been approved and your receipt and licence documents are in your Account Inbox.', '<p style="color:#d8d2c5;line-height:1.7">Order <strong>' + escapeHtml(order.order_code) + '</strong> has been approved. Your official receipt <strong>' + escapeHtml(order.receipt_number) + '</strong> and licence agreement are available in your Account Inbox.</p>' + button(receipt, 'Open receipt & licence'), env);
  return { subject: 'Successfully purchased ' + (order.first_beat_title || 'your WemaBeatz production'), html, text: 'Payment approved for order ' + order.order_code + '. Receipt ' + order.receipt_number + ' and licence agreement: ' + receipt };
}

export function orderRejectedEmail(env, order) {
  const html = frame('Payment needs attention', 'Your payment submission was not approved.', '<p style="color:#d8d2c5;line-height:1.7">Order <strong>' + escapeHtml(order.order_code) + '</strong> could not be approved.</p><p style="padding:16px;background:#251b17;border-left:3px solid #d4af37;color:#f3d9c9;line-height:1.7"><strong>Reason:</strong> ' + escapeHtml(order.rejection_reason) + '</p><p style="color:#d8d2c5;line-height:1.7">Please contact support if you need help correcting the submission.</p>' + button(SOCIALS.support, 'Contact WemaBeatz'), env);
  return { subject: 'Action required — WemaBeatz263 order ' + order.order_code, html, text: 'Order ' + order.order_code + ' was not approved. Reason: ' + order.rejection_reason + '. Support: wemabeatz263@gmail.com' };
}

export function securityNoticeEmail(env, user, message) {
  const html = frame('Account security notice', 'A security-related change was made to your WemaBeatz account.', '<p style="color:#d8d2c5;line-height:1.7">Hi ' + escapeHtml(user.full_name) + ',</p><p style="color:#d8d2c5;line-height:1.7">' + escapeHtml(message) + '</p><p style="color:#d8d2c5;line-height:1.7">If you did not make this change, contact support immediately.</p>' + button(SOCIALS.support, 'Contact support'), env);
  return { subject: 'WemaBeatz263 account security notice', html, text: message + '. Contact support: wemabeatz263@gmail.com' };
}

export function collaborationEmails(env, request) {
  const sender = String(env.ADMIN_EMAIL || 'wemabeatz263@gmail.com').trim().toLowerCase();
  const adminHtml = frame(
    'New collaboration request',
    'A new WEMABEATZ collaboration enquiry was received.',
    '<p style="color:#d8d2c5;line-height:1.7">A new project enquiry was submitted through WEMABEATZ.</p>' +
      '<p style="color:#d8d2c5;line-height:1.7"><strong>Name:</strong> ' + escapeHtml(request.name) +
      '<br><strong>Email:</strong> ' + escapeHtml(request.email) +
      '<br><strong>Country:</strong> ' + escapeHtml(request.country || 'Not provided') +
      '<br><strong>Project:</strong> ' + escapeHtml(request.request_type) + '</p>' +
      '<p style="color:#d8d2c5;line-height:1.7;white-space:pre-wrap">' + escapeHtml(request.details) + '</p>' +
      button('mailto:' + encodeURIComponent(request.email), 'Reply to requester'),
    env
  );
  const requesterHtml = frame(
    'Your collaboration enquiry was received',
    'WEMABEATZ has saved your project enquiry.',
    '<p style="color:#d8d2c5;line-height:1.7">Hi ' + escapeHtml(request.name) +
      ', your project enquiry has been received by WEMABEATZ. We will review the details and reply using this email address.</p>' +
      '<p style="color:#d8d2c5;line-height:1.7"><strong>Project type:</strong> ' + escapeHtml(request.request_type) +
      '<br><strong>Reference:</strong> ' + escapeHtml(request.request_id) + '</p>' +
      button(siteUrl(env) + '/contact', 'Contact WEMABEATZ'),
    env
  );
  return {
    admin: {
      to: sender,
      subject: 'New WEMABEATZ collaboration request — ' + request.request_type,
      html: adminHtml,
      text: 'New collaboration request ' + request.request_id + '\\nName: ' + request.name +
        '\\nEmail: ' + request.email + '\\nCountry: ' + (request.country || 'Not provided') +
        '\\nProject: ' + request.request_type + '\\n\\n' + request.details
    },
    requester: {
      to: request.email,
      subject: 'WEMABEATZ received your collaboration enquiry',
      html: requesterHtml,
      text: 'Hi ' + request.name + ', your WEMABEATZ collaboration request ' + request.request_id +
        ' has been received. We will reply using this email address.'
    }
  };
}

export async function sendEmail(env, { to, subject, html, text }) {
  if (!String(env.RESEND_API_KEY || '').trim() || !String(env.EMAIL_FROM || '').trim()) {
    throw Object.assign(new Error('Transactional email is not configured. Add RESEND_API_KEY and EMAIL_FROM in Cloudflare Pages Production.'), {
      status: 503,
      code: 'EMAIL_NOT_CONFIGURED'
    });
  }
  const recipient = String(to || '').trim();
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipient)) {
    throw Object.assign(new Error('The email recipient address is invalid.'), { status: 400, code: 'EMAIL_RECIPIENT_INVALID' });
  }
  if (!String(subject || '').trim() || !String(html || '').trim() || !String(text || '').trim()) {
    throw Object.assign(new Error('The transactional email is missing required content.'), { status: 500, code: 'EMAIL_CONTENT_INVALID' });
  }
  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + env.RESEND_API_KEY,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [recipient],
        subject,
        html,
        text,
        reply_to: env.EMAIL_REPLY_TO || 'wemabeatz263@gmail.com'
      })
    });
  } catch (error) {
    console.error('[WEMABEATZ] Transactional email provider request failed:', { code: 'EMAIL_PROVIDER_NETWORK' });
    throw Object.assign(new Error('The email provider could not be reached. Check your network and try again.'), {
      status: 502,
      code: 'EMAIL_PROVIDER_NETWORK'
    });
  }
  let responseBody = {};
  try {
    responseBody = await response.json();
  } catch (error) {
    responseBody = {};
  }
  if (!response.ok) {
    console.error('[WEMABEATZ] Transactional email provider rejected a message:', {
      status: response.status,
      provider_code: String(responseBody?.name || responseBody?.code || 'provider_error').slice(0, 80)
    });
    throw Object.assign(new Error('The email provider rejected the message. Verify the sender domain and email configuration.'), {
      status: response.status === 429 ? 503 : 502,
      code: 'EMAIL_PROVIDER_REJECTED'
    });
  }
  return { sent: true, id: responseBody.id || null };
}
