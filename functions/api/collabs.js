import { json, errorJson, readJson } from '../_shared/http.js';
import { collaborationEmails, sendEmail } from '../lib/email.js';

export async function onRequestPost({ request, env }) {
  try {
    const body = await readJson(request, 12000);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const country = String(body.country || '').trim();
    const requestType = String(body.request_type || '').trim();
    const details = String(body.details || '').trim();
    const consent = body.consent === true;
    if (name.length < 2 || name.length > 100) return errorJson('Enter your name (2–100 characters).', 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return errorJson('Enter a valid email address.', 400);
    if (country.length > 80 || requestType.length < 2 || requestType.length > 80 || details.length < 20 || details.length > 4000) {
      return errorJson('Choose a project type and provide 20–4,000 characters of project details.', 400);
    }
    if (!consent) return errorJson('Consent is required before WEMABEATZ can use these details to respond.', 400);
    const id = crypto.randomUUID();
    const consentAcceptedAt = new Date().toISOString();
    await env.DB.prepare('INSERT INTO collaboration_requests(id,name,email,country,request_type,details,consent_accepted_at,consent_version) VALUES(?,?,?,?,?,?,?,?)')
      .bind(id, name, email, country || null, requestType, details, consentAcceptedAt, '2026-12-29-v1').run();
    const requestRecord = { request_id: id, name, email, country, request_type: requestType, details, consent_accepted_at: consentAcceptedAt, consent_version: '2026-12-29-v1' };
    const messages = collaborationEmails(env, requestRecord);
    const deliveries = await Promise.allSettled([
      sendEmail(env, messages.admin),
      sendEmail(env, messages.requester)
    ]);
    const emailNotificationsSent = deliveries.every(result => result.status === 'fulfilled' && result.value?.sent === true);
    if (!emailNotificationsSent) {
      console.error('[WEMABEATZ] Collaboration request saved but one or more email notifications failed:', {
        request_id: id,
        admin_sent: deliveries[0]?.status === 'fulfilled' && deliveries[0].value?.sent === true,
        requester_sent: deliveries[1]?.status === 'fulfilled' && deliveries[1].value?.sent === true
      });
    }
    return json({
      ok: true,
      request_id: id,
      email_notifications_sent: emailNotificationsSent,
      message: emailNotificationsSent
        ? 'Your collaboration enquiry was saved and an email confirmation was sent.'
        : 'Your collaboration enquiry was saved, but email confirmation is temporarily unavailable. WEMABEATZ can still review the saved request.'
    }, 201);
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'Your collaboration enquiry could not be saved.' : error.message, status);
  }
}
