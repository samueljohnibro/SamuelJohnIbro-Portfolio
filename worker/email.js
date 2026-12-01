/**
 * Transactional Email Abstraction (Resend) with honest delivery logging in D1.
 * Never reports an email as sent unless the provider returns HTTP 2xx.
 */

import { cleanSingleLine, formatMoney } from './shared.js'

export function isTransactionalEmailConfigured(env) {
  const apiKey = env?.RESEND_API_KEY?.trim()
  const from = (env?.EMAIL_FROM || env?.INVITE_FROM_EMAIL || '').trim()
  return Boolean(apiKey && from)
}

export async function sendTransactionalEmail(
  env,
  {
    to,
    subject,
    text,
    html = '',
    replyTo = '',
    templateKey = 'generic',
    entityType = '',
    entityId = '',
  }
) {
  const recipient = cleanSingleLine(to, 160)
  const cleanSubject = cleanSingleLine(subject, 200)
  const from = (env?.EMAIL_FROM || env?.INVITE_FROM_EMAIL || '').trim()
  const apiKey = env?.RESEND_API_KEY?.trim()
  const effectiveReplyTo = (replyTo || env?.EMAIL_REPLY_TO || env?.INVITE_REPLY_TO || '').trim()

  const logDelivery = async (status, messageId = '', errorMessage = '') => {
    if (!env?.DB || !recipient) return
    try {
      await env.DB.prepare(
        `INSERT INTO email_deliveries (
          id, entity_type, entity_id, recipient_email, subject, template_key,
          provider, provider_message_id, status, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'resend', ?, ?, ?, ?)`
      )
        .bind(
          crypto.randomUUID().replace(/-/g, ''),
          cleanSingleLine(entityType, 60),
          cleanSingleLine(entityId, 80),
          recipient,
          cleanSubject,
          cleanSingleLine(templateKey, 60),
          cleanSingleLine(messageId, 120),
          status,
          cleanSingleLine(errorMessage, 300),
          new Date().toISOString()
        )
        .run()
    } catch {
      // Never fail primary request on delivery log error
    }
  }

  if (!apiKey || !from) {
    await logDelivery('unconfigured', '', 'RESEND_API_KEY or EMAIL_FROM/INVITE_FROM_EMAIL missing')
    return {
      sent: false,
      configured: false,
      status: 'unconfigured',
      reason: 'Transactional email delivery is not configured on the server.',
    }
  }

  if (!recipient) {
    return { sent: false, configured: true, status: 'failed', reason: 'Missing recipient email.' }
  }

  try {
    const payload = {
      from,
      to: [recipient],
      subject: cleanSubject,
      text: String(text || ''),
    }
    if (html) payload.html = html
    if (effectiveReplyTo) payload.reply_to = effectiveReplyTo

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })

    const result = await res.json().catch(() => ({}))
    if (!res.ok) {
      const errMsg = result?.message || result?.error || `Provider HTTP ${res.status}`
      await logDelivery('failed', '', errMsg)
      return {
        sent: false,
        configured: true,
        status: 'failed',
        reason: errMsg,
      }
    }

    const msgId = result?.id || ''
    await logDelivery('sent', msgId, '')
    return {
      sent: true,
      configured: true,
      status: 'sent',
      id: msgId,
    }
  } catch (err) {
    const errMsg = err?.message || 'Network error while sending email.'
    await logDelivery('failed', '', errMsg)
    return {
      sent: false,
      configured: true,
      status: 'failed',
      reason: errMsg,
    }
  }
}

export function buildEnquiryConfirmationEmail({
  customerName,
  referenceCode,
  serviceTitle,
  enquiryType,
}) {
  const kindLabel =
    enquiryType === 'quote'
      ? 'quotation request'
      : enquiryType === 'consultation'
        ? 'consultation request'
        : 'project enquiry'
  const subject = `Received your ${kindLabel} (${referenceCode}) — Samuel John-Ibro`
  const text = [
    `Hi ${customerName},`,
    '',
    `Thank you for reaching out regarding ${serviceTitle || 'my services'}. Your ${kindLabel} has been recorded under reference ${referenceCode}.`,
    '',
    'I will review your details and follow up with clear next steps shortly.',
    '',
    'Best regards,',
    'Samuel John-Ibro',
  ].join('\n')
  return { subject, text }
}

export function buildOrderCreatedEmail({
  customerName,
  orderReference,
  serviceTitle,
  totalMinor,
  currency,
  trackingUrl,
  paymentArrangement,
}) {
  const subject = `Order ${orderReference} created — ${serviceTitle}`
  const text = [
    `Hi ${customerName},`,
    '',
    `Your order (${orderReference}) for "${serviceTitle}" has been created.`,
    `Agreed Total: ${formatMoney(totalMinor, currency)}`,
    `Payment Arrangement: ${paymentArrangement}`,
    '',
    `Track your order status, milestones, and updates securely here:`,
    trackingUrl,
    '',
    'Keep this private link safe — only people with this link can view your order status.',
    '',
    'Best regards,',
    'Samuel John-Ibro',
  ].join('\n')
  return { subject, text }
}

export function buildOrderStatusUpdateEmail({
  customerName,
  orderReference,
  newStatus,
  publicNote,
  trackingUrl,
}) {
  const subject = `Order ${orderReference} status updated: ${newStatus}`
  const text = [
    `Hi ${customerName},`,
    '',
    `Your order (${orderReference}) has been updated to: ${newStatus}.`,
    ...(publicNote ? ['', `Note: ${publicNote}`] : []),
    '',
    `View full order details:`,
    trackingUrl,
    '',
    'Best regards,',
    'Samuel John-Ibro',
  ].join('\n')
  return { subject, text }
}

export function buildConsultationEmail({
  customerName,
  referenceCode,
  serviceTitle,
  scheduledDate,
  startTime,
  endTime,
  timezone,
  status,
  meetingUrl = '',
}) {
  const subject = `Consultation ${status} (${referenceCode}) — ${scheduledDate} ${startTime}`
  const text = [
    `Hi ${customerName},`,
    '',
    `Your consultation (${referenceCode}) for ${serviceTitle || 'Advisory'} is ${status}.`,
    `Date: ${scheduledDate}`,
    `Time: ${startTime} – ${endTime} (${timezone})`,
    ...(meetingUrl ? [`Meeting Link: ${meetingUrl}`] : []),
    '',
    'Best regards,',
    'Samuel John-Ibro',
  ].join('\n')
  return { subject, text }
}
