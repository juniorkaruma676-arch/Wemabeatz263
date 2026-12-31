import { json, errorJson } from '../../../_shared/http.js';
import { requireD1Admin } from '../../../_shared/d1-auth.js';

const ID_PATTERN = /^[0-9a-f-]{36}$/i;
const PREFIX = { receipt: 'WMZ-RCP', licence: 'WMZ-LIC' };

async function nextNumber(env, type, year) {
  const row = await env.DB.prepare(
    'INSERT INTO document_sequences(document_type,document_year,last_value) VALUES(?,?,1) ON CONFLICT(document_type,document_year) DO UPDATE SET last_value=document_sequences.last_value+1 RETURNING last_value'
  ).bind(type, year).first();
  const number = Number(row?.last_value);
  if (!Number.isInteger(number) || number < 1) throw new Error('Document number allocation failed.');
  return PREFIX[type] + '-' + year + '-' + String(number).padStart(4, '0');
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function listDocuments(env) {
  const [receipts,licences,legacyLicences,acceptances,signatures,reissues]=await Promise.all([
    env.DB.prepare(
      `SELECT r.id,r.order_id,o.order_code,o.status,o.workflow_status,r.receipt_number,r.created_at AS issued_at,
              u.full_name AS buyer_name,u.email AS buyer_email,gr.status AS registry_status,
              gr.checksum_sha256,gr.error_log,gr.payload_json,r.html_document
         FROM receipts r JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=o.user_id
         LEFT JOIN generated_receipts gr ON gr.order_id=r.order_id
        ORDER BY r.created_at DESC LIMIT 300`
    ).all(),
    env.DB.prepare(
      `SELECT g.id,g.order_id,g.order_item_id,o.order_code,o.status,o.workflow_status,
              g.document_number,oi.beat_title,oi.license_name AS licence_name,g.agreement_version,
              g.terms_snapshot,o.buyer_name,u.email AS buyer_email,g.status AS registry_status,
              g.checksum_sha256,g.error_log,g.payload_json,g.issued_at
         FROM generated_licence_documents g
         JOIN orders o ON o.id=g.order_id
         JOIN order_items oi ON oi.id=g.order_item_id
         JOIN users u ON u.id=g.user_id
        ORDER BY g.issued_at DESC LIMIT 500`
    ).all(),
    env.DB.prepare(
      `SELECT la.id,la.order_id,la.order_item_id,o.order_code,o.status,o.workflow_status,
              la.licence_number AS document_number,la.licence_name,la.terms_version,
              la.signed_at AS issued_at,la.buyer_name,u.email AS buyer_email,
              'legacy' AS registry_status,la.html_document
         FROM license_agreements la
         JOIN orders o ON o.id=la.order_id
         JOIN users u ON u.id=o.user_id
        WHERE NOT EXISTS(
          SELECT 1 FROM generated_licence_documents g
           WHERE g.order_id=la.order_id AND g.order_item_id=la.order_item_id
        )
        ORDER BY la.created_at DESC LIMIT 500`
    ).all(),
    env.DB.prepare(
      'SELECT aa.id,aa.user_id,aa.order_id,aa.order_item_id,aa.agreement_id,aa.agreement_version,aa.accepted_at,aa.acceptance_type,u.email FROM agreement_acceptances aa JOIN users u ON u.id=aa.user_id ORDER BY aa.accepted_at DESC LIMIT 500'
    ).all(),
    env.DB.prepare(
      'SELECT es.id,es.user_id,es.order_id,es.order_item_id,es.signature_type,es.typed_signature,es.signer_legal_name,es.signed_at,es.agreement_version,u.email FROM electronic_signature_records es JOIN users u ON u.id=es.user_id ORDER BY es.signed_at DESC LIMIT 500'
    ).all(),
    env.DB.prepare(
      'SELECT id,document_type,original_document_id,order_id,order_item_id,user_id,reissue_number,status,error_log,issued_at,created_at FROM generated_document_reissues ORDER BY created_at DESC LIMIT 300'
    ).all()
  ]);
  return json({
    receipts:receipts.results||[],
    licences:[...(licences.results||[]),...(legacyLicences.results||[])],
    acceptances:acceptances.results||[],
    signatures:signatures.results||[],
    reissues:reissues.results||[]
  },200,{'cache-control':'no-store'});
}

async function getDocument(env,type,documentId) {
  if(type==='receipt') {
    const row=await env.DB.prepare(
      `SELECT r.id,r.order_id,r.receipt_number,r.payload_json,r.html_document,
              o.order_code,o.status,o.workflow_status,o.payment_verification_status,o.total_cents,o.currency,
              o.buyer_name,o.buyer_signature_name,o.payment_method,o.customer_reference,o.created_at,o.approved_at,
              o.terms_accepted_at,u.email
         FROM receipts r JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=o.user_id
        WHERE r.id=? LIMIT 1`
    ).bind(documentId).first();
    if(!row)return errorJson('Receipt not found.',404);
    const items=await env.DB.prepare(
      'SELECT beat_title AS title,license_name FROM order_items WHERE order_id=? ORDER BY rowid'
    ).bind(row.order_id).all();
    return json({
      document_type:'receipt',document_id:row.id,receipt_number:row.receipt_number,
      html_document:row.html_document,payload:JSON.parse(row.payload_json||'{}'),
      order:{
        order_code:row.order_code,status:row.status,workflow_status:row.workflow_status,
        payment_verification_status:row.payment_verification_status,total_cents:row.total_cents,
        currency:row.currency,buyer_name:row.buyer_name,buyer_signature_name:row.buyer_signature_name,
        customer_name:row.buyer_name,payment_reference:row.customer_reference,payment_method:row.payment_method,
        created_at:row.created_at,approved_at:row.approved_at,receipt_number:row.receipt_number,items:items.results||[]
      }
    },200,{'cache-control':'no-store'});
  }
  const generated=await env.DB.prepare(
    `SELECT g.id,g.order_id,g.order_item_id,g.document_number,g.agreement_version,g.terms_snapshot,g.payload_json,
            o.order_code,o.status,o.workflow_status,o.payment_verification_status,o.receipt_number,o.terms_accepted_at,
            o.buyer_name,o.buyer_signature_name,o.created_at,o.approved_at,oi.beat_title,oi.license_name,
            oi.unit_price_cents,u.email
       FROM generated_licence_documents g
       JOIN orders o ON o.id=g.order_id
       JOIN order_items oi ON oi.id=g.order_item_id
       JOIN users u ON u.id=g.user_id
      WHERE g.id=? LIMIT 1`
  ).bind(documentId).first();
  if(generated){
    const payload=JSON.parse(generated.payload_json||'{}');
    return json({
      document_type:'licence',document_id:generated.id,document_number:generated.document_number,
      html_document:payload.html_document||null,payload,
      order:{
        order_code:generated.order_code,status:generated.status,workflow_status:generated.workflow_status,
        payment_verification_status:generated.payment_verification_status,receipt_number:generated.receipt_number,
        buyer_name:generated.buyer_name,buyer_signature_name:generated.buyer_signature_name,
        terms_accepted_at:generated.terms_accepted_at,created_at:generated.created_at,approved_at:generated.approved_at
      },
      licence:{
        beat_title:generated.beat_title,license_name:generated.license_name,terms_version:generated.agreement_version,
        terms_snapshot:generated.terms_snapshot,buyer_name:generated.buyer_name,
        buyer_signature_name:generated.buyer_signature_name,signed_at:generated.approved_at||generated.terms_accepted_at,
        price_cents:generated.unit_price_cents
      }
    },200,{'cache-control':'no-store'});
  }
  const legacy=await env.DB.prepare(
    `SELECT la.id,la.order_id,la.licence_number,la.licence_name,la.terms_version,la.terms_snapshot,
            la.buyer_name,la.buyer_signature_name,la.signed_at,la.html_document,
            o.order_code,o.status,o.workflow_status,o.payment_verification_status,o.receipt_number,
            o.terms_accepted_at,o.total_cents,o.created_at,o.approved_at,u.email
       FROM license_agreements la JOIN orders o ON o.id=la.order_id JOIN users u ON u.id=o.user_id
      WHERE la.id=? LIMIT 1`
  ).bind(documentId).first();
  if(!legacy)return errorJson('Licence document not found.',404);
  const item=legacy.order_item_id?await env.DB.prepare('SELECT beat_title,unit_price_cents FROM order_items WHERE id=?').bind(legacy.order_item_id).first():null;
  return json({
    document_type:'licence',document_id:legacy.id,document_number:legacy.licence_number,html_document:legacy.html_document,
    order:{
      order_code:legacy.order_code,status:legacy.status,workflow_status:legacy.workflow_status,
      payment_verification_status:legacy.payment_verification_status,receipt_number:legacy.receipt_number,
      buyer_name:legacy.buyer_name,buyer_signature_name:legacy.buyer_signature_name,
      terms_accepted_at:legacy.terms_accepted_at,created_at:legacy.created_at,approved_at:legacy.approved_at
    },
    licence:{
      beat_title:item?.beat_title||'Purchased WEMABEATZ production',license_name:legacy.licence_name,
      terms_version:legacy.terms_version,terms_snapshot:legacy.terms_snapshot,buyer_name:legacy.buyer_name,
      buyer_signature_name:legacy.buyer_signature_name,signed_at:legacy.signed_at,price_cents:item?.unit_price_cents||legacy.total_cents
    }
  },200,{'cache-control':'no-store'});
}

async function reissue(request,env,admin,type,documentId) {
  if(!ID_PATTERN.test(documentId))return errorJson('Document identifier is invalid.',400);
  const body=await readJson(request,6000);
  const reason=String(body.reason||'').trim();
  if(reason.length<5||reason.length>1200)return errorJson('Enter a reissue reason between 5 and 1,200 characters.',400);
  const now = new Date().toISOString();
  const year = new Date().getUTCFullYear();
  if (type === 'receipt') {
    const source = await env.DB.prepare(
      `SELECT r.id,r.order_id,r.receipt_number,r.payload_json,r.html_document,o.order_code,o.status,o.workflow_status,o.user_id
         FROM receipts r JOIN orders o ON o.id=r.order_id WHERE r.id=? LIMIT 1`
    ).bind(documentId).first();
    if (!source) return errorJson('Original receipt not found.', 404);
    if (source.status !== 'approved' || !['APPROVED','COMPLETED'].includes(source.workflow_status)) {
      return errorJson('A receipt can only be reissued for an approved, verified order.', 409);
    }
    const number = await nextNumber(env, 'receipt', year);
    const html = String(source.html_document || '').replaceAll(source.receipt_number, number);
    if (!html || html === source.html_document && source.receipt_number !== number) {
      return errorJson('The original receipt document is incomplete and cannot be safely reissued.', 409);
    }
    const checksum = await sha256(html);
    const oldPayload = JSON.parse(source.payload_json || '{}');
    const snapshot = {
      original_document_id: source.id,
      original_receipt_number: source.receipt_number,
      receipt_number: number,
      order_code: source.order_code,
      payload: oldPayload,
      html_document: html,
      reissue_reason:reason,
      reissued_at: now
    };
    const reissueId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO generated_document_reissues(
           id,document_type,original_document_id,order_id,user_id,reissue_number,original_version,
           immutable_snapshot_json,storage_provider,checksum_sha256,status,issued_at
         ) VALUES(?,?,?,?,?,?,?,?, 'database_html',?,'issued',?)`
      ).bind(reissueId,'receipt',source.id,source.order_id,source.user_id,number,'receipt-v1',JSON.stringify(snapshot),checksum,now),
      env.DB.prepare(
        'INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)'
      ).bind(crypto.randomUUID(),admin.id,'document.receipt_reissued','order',source.order_id,JSON.stringify({source_document_id:source.id,new_document_number:number,checksum,reason})),
      env.DB.prepare(
        'INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)'
      ).bind(crypto.randomUUID(),admin.id,'document.receipt_reissued','receipt',source.id,JSON.stringify({new_document_number:number,checksum,reason}))
    ]);
    return json({ ok:true, document_type:type, reissue_id:reissueId, document_number:number, checksum_sha256:checksum });
  }

  const generatedLicence=await env.DB.prepare(
    `SELECT g.id,g.order_id,g.order_item_id,g.user_id,g.document_number,g.agreement_version,
            g.terms_snapshot,g.payload_json,g.status,o.order_code,o.workflow_status,o.status AS order_status,
            o.buyer_name,o.buyer_signature_name
       FROM generated_licence_documents g JOIN orders o ON o.id=g.order_id
      WHERE g.id=? LIMIT 1`
  ).bind(documentId).first();
  if(generatedLicence){
    if(generatedLicence.order_status!=='approved'||!['APPROVED','COMPLETED'].includes(generatedLicence.workflow_status)) {
      return errorJson('A licence agreement can only be reissued for an approved, verified order.',409);
    }
    const oldPayload=JSON.parse(generatedLicence.payload_json||'{}');
    const oldHtml=String(oldPayload.html_document||'');
    if(!oldHtml)return errorJson('The original licence PDF source is missing. It cannot be safely reissued.',409);
    const number=await nextNumber(env,'licence',year);
    const html=oldHtml.replaceAll(generatedLicence.document_number,number);
    const checksum=await sha256(html);
    const snapshot={
      original_document_id:generatedLicence.id,
      original_document_number:generatedLicence.document_number,
      document_number:number,
      order_code:generatedLicence.order_code,
      agreement_version:generatedLicence.agreement_version,
      terms_snapshot:generatedLicence.terms_snapshot,
      payload:oldPayload,
      html_document:html,
      reissue_reason:reason,
      reissued_at:now
    };
    const reissueId=crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO generated_document_reissues(
          id,document_type,original_document_id,order_id,order_item_id,user_id,reissue_number,original_version,
          immutable_snapshot_json,storage_provider,checksum_sha256,status,issued_at
         ) VALUES(?,'licence',?,?,?,?,?,?,?,'database_html',?,'issued',?)`
      ).bind(reissueId,generatedLicence.id,generatedLicence.order_id,generatedLicence.order_item_id,generatedLicence.user_id,
        number,generatedLicence.agreement_version,JSON.stringify(snapshot),checksum,now),
      env.DB.prepare(
        'INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)'
      ).bind(crypto.randomUUID(),admin.id,'document.licence_reissued','order',generatedLicence.order_id,
        JSON.stringify({source_document_id:generatedLicence.id,new_document_number:number,agreement_version:generatedLicence.agreement_version,checksum,reason})),
      env.DB.prepare(
        'INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)'
      ).bind(crypto.randomUUID(),admin.id,'document.licence_reissued','licence_document',generatedLicence.id,
        JSON.stringify({new_document_number:number,agreement_version:generatedLicence.agreement_version,checksum,reason}))
    ]);
    return json({ok:true,document_type:'licence',reissue_id:reissueId,document_number:number,checksum_sha256:checksum});
  }

  const source = await env.DB.prepare(
    `SELECT la.id,la.order_id,la.order_item_id,la.licence_number,la.licence_name,
            la.terms_version,la.terms_snapshot,la.buyer_name,la.buyer_signature_name,
            la.signed_at,la.html_document,o.order_code,o.status,o.workflow_status,o.user_id
       FROM license_agreements la JOIN orders o ON o.id=la.order_id WHERE la.id=? LIMIT 1`
  ).bind(documentId).first();
  if (!source) return errorJson('Original licence agreement not found.', 404);
  if (source.status !== 'approved' || !['APPROVED','COMPLETED'].includes(source.workflow_status)) {
    return errorJson('A licence agreement can only be reissued for an approved, verified order.', 409);
  }
  const number = await nextNumber(env, 'licence', year);
  const html = String(source.html_document || '').replaceAll(source.licence_number, number);
  if (!html) return errorJson('The original licence agreement is incomplete and cannot be safely reissued.', 409);
  const checksum = await sha256(html);
  const snapshot = {
    original_document_id:source.id,
    original_document_number:source.licence_number,
    document_number:number,
    order_code:source.order_code,
    licence_name:source.licence_name,
    agreement_version:source.terms_version,
    terms_snapshot:source.terms_snapshot,
    buyer_name:source.buyer_name,
    buyer_signature_name:source.buyer_signature_name,
    signed_at:source.signed_at,
    html_document:html,
    reissue_reason:reason,
    reissued_at:now
  };
  const reissueId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO generated_document_reissues(
         id,document_type,original_document_id,order_id,order_item_id,user_id,reissue_number,original_version,
         immutable_snapshot_json,storage_provider,checksum_sha256,status,issued_at
       ) VALUES(?,?,?,?,?,?,?,?,?,'database_html',?,'issued',?)`
    ).bind(reissueId,'licence',source.id,source.order_id,source.order_item_id,source.user_id,number,source.terms_version,JSON.stringify(snapshot),checksum,now),
    env.DB.prepare(
      'INSERT INTO audit_logs(id,actor_user_id,action,entity,entity_id,details_json) VALUES(?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(),admin.id,'document.licence_reissued','order',source.order_id,JSON.stringify({source_document_id:source.id,new_document_number:number,agreement_version:source.terms_version,checksum,reason})),
    env.DB.prepare(
      'INSERT INTO admin_audit_logs(id,admin_id,action,target_entity,target_id,changed_fields_json) VALUES(?,?,?,?,?,?)'
    ).bind(crypto.randomUUID(),admin.id,'document.licence_reissued','licence_agreement',source.id,JSON.stringify({new_document_number:number,agreement_version:source.terms_version,checksum,reason}))
  ]);
  return json({ ok:true, document_type:type, reissue_id:reissueId, document_number:number, checksum_sha256:checksum });
}

export async function onRequest({ request, env }) {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  try {
    const admin = await requireD1Admin(request, env);
    if (request.method === 'GET' && path === '/api/admin/documents') return await listDocuments(env);
    const getMatch=path.match(/^\/api\/admin\/documents\/(receipt|licence)\/([0-9a-f-]{36})$/i);
    if(request.method==='GET'&&getMatch)return await getDocument(env,getMatch[1].toLowerCase(),getMatch[2]);
    const match = path.match(/^\/api\/admin\/documents\/(receipt|licence)\/([0-9a-f-]{36})\/reissue$/i);
    if (request.method === 'POST' && match) return await reissue(request, env, admin, match[1].toLowerCase(), match[2]);
    return errorJson('Administrator document endpoint not found.', 404);
  } catch (error) {
    const status = Number(error?.status) || 500;
    console.error('[WEMABEATZ] Administrator document request failed:', { path, status });
    return errorJson(status >= 500 ? 'Administrator documents are temporarily unavailable.' : error.message, status);
  }
}
