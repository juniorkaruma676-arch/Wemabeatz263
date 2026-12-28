import { json, errorJson, readJson } from '../_shared/http.js';

export async function onRequestPost({ request, env }) {
  try {
    const body = await readJson(request, 12000);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const country = String(body.country || '').trim();
    const requestType = String(body.request_type || '').trim();
    const details = String(body.details || '').trim();
    if (name.length < 2 || name.length > 120) return errorJson('Enter your name (2–120 characters).', 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return errorJson('Enter a valid email address.', 400);
    if (country.length > 80 || requestType.length < 2 || requestType.length > 80 || details.length < 10 || details.length > 5000) {
      return errorJson('Complete the country, project type and project details.', 400);
    }
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO collaboration_requests(id,name,email,country,request_type,details) VALUES(?,?,?,?,?,?)')
      .bind(id, name, email, country || null, requestType, details).run();
    return json({ ok: true, request_id: id, message: 'Your collaboration enquiry has been received.' }, 201);
  } catch (error) {
    const status = Number(error?.status) || 500;
    return errorJson(status >= 500 ? 'Your collaboration enquiry could not be saved.' : error.message, status);
  }
}
