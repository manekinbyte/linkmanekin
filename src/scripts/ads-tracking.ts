import { whatsappUrl, withAdsRef } from '../lib/quote.mjs';

interface AdsWindow extends Window {
  dataLayer?: Record<string, unknown>[];
}

const ATTRIBUTION_KEY = 'lm_ads_attribution';
const fields = ['gclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term'] as const;
type Attribution = Partial<Record<(typeof fields)[number], string>>;

function captureAttribution(): Attribution {
  const attribution: Attribution = {};
  try {
    const saved = JSON.parse(sessionStorage.getItem(ATTRIBUTION_KEY) || '{}');
    for (const field of fields) {
      if (typeof saved?.[field] === 'string') attribution[field] = saved[field];
    }
  } catch {
    // The URL still provides attribution when storage is unavailable or invalid.
  }

  const params = new URLSearchParams(window.location.search);
  let changed = false;
  for (const field of fields) {
    const value = params.get(field)?.trim();
    if (!value) continue;
    attribution[field] = value;
    changed = true;
  }
  if (changed) {
    try {
      sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution));
    } catch {
      // Keep attribution in memory for the current page.
    }
  }
  return attribution;
}

const attribution = captureAttribution();

export function getAdsAttribution(): Attribution {
  return { ...attribution };
}

export function pushTrackingEvent(
  eventName: string,
  details: Record<string, unknown> = {},
) {
  const adsWindow: AdsWindow = window;
  const attr = getAdsAttribution();
  (adsWindow.dataLayer ??= []).push({
    event: eventName,
    page_path: window.location.pathname,
    page_title: document.title,
    has_gclid: Boolean(attr.gclid),
    ...(attr.gclid ? { gclid: attr.gclid } : {}),
    ...details,
  });
}

export function pushWhatsAppLeadEvent(details: Record<string, unknown>) {
  pushTrackingEvent('whatsapp_click', details);
}

const OUTBOUND_HOSTS: Array<[string, string]> = [
  ['shopee.co.id', 'shopee'],
  ['tokopedia.com', 'tokopedia'],
  ['instagram.com', 'instagram'],
  ['tiktok.com', 'tiktok'],
];

function matchDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function detectOutboundChannel(anchor: HTMLAnchorElement): string | null {
  try {
    const parsed = new URL(anchor.href, window.location.origin);
    const host = parsed.hostname.toLowerCase();
    for (const [domain, channel] of OUTBOUND_HOSTS) {
      if (matchDomain(host, domain)) return channel;
    }
    if (
      host === 'maps.app.goo.gl' ||
      host === 'maps.google.com' ||
      ((matchDomain(host, 'google.com') || matchDomain(host, 'google.co.id')) &&
        parsed.pathname.startsWith('/maps'))
    ) {
      return 'google_maps';
    }
  } catch {
    return null;
  }
  return null;
}

export function openWhatsAppLead(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.dataset.trackedLead = '';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

function ctaLabel(el: Element): string {
  return (el.textContent || '').trim() || el.getAttribute('aria-label')?.trim() || '';
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;

  const quoteBtn = event.target.closest<HTMLElement>('[data-quote-open]');
  if (quoteBtn) {
    pushTrackingEvent('quote_modal_open', {
      product_id: quoteBtn.dataset.quoteOpen || '',
      cta_text: ctaLabel(quoteBtn),
    });
  }

  const specBtn = event.target.closest<HTMLElement>('[data-spec-open]');
  if (specBtn) {
    const productName =
      specBtn
        .closest('article, .card, li, section')
        ?.querySelector('h2, h3, h4')
        ?.textContent?.trim() || '';
    pushTrackingEvent('view_product_spec', {
      product_id: specBtn.dataset.specOpen || '',
      product_name: productName,
      cta_text: ctaLabel(specBtn),
    });
  }

  const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
  if (!anchor) return;
  if (anchor.hostname === 'wa.me' && !anchor.hasAttribute('data-tracked-lead')) {
    // Runs before the browser follows the link, so the new href is the one opened.
    anchor.href = withAdsRef(anchor.href, attribution.gclid);
    pushWhatsAppLeadEvent({
      lead_source: 'wa_link',
      link_url: anchor.href,
      cta_text: ctaLabel(anchor),
    });
    return;
  }

  const channel = detectOutboundChannel(anchor);
  if (channel) {
    pushTrackingEvent('outbound_channel_click', {
      channel,
      link_url: anchor.href,
      cta_text: ctaLabel(anchor),
    });
  }
});

document.querySelectorAll<HTMLFormElement>('form[data-inline-rfq]').forEach((form) => {
  const error = form.querySelector<HTMLElement>('[data-rfq-error]')!;
  const businessInput = form.querySelector<HTMLInputElement>('[name="business"]')!;
  const cityInput = form.querySelector<HTMLInputElement>('[name="city"]')!;
  const required = [
    { input: businessInput, message: 'Isi nama Anda atau nama toko.' },
    { input: cityInput, message: 'Isi kota tujuan pengiriman.' },
  ];

  function clearError() {
    error.hidden = true;
    error.textContent = '';
    for (const { input } of required) {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  }

  form.addEventListener('input', (event) => {
    if (event.target instanceof HTMLInputElement &&
        event.target.getAttribute('aria-invalid') === 'true' &&
        event.target.value.trim()) clearError();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearError();
    const missing = required.find(({ input }) => !input.value.trim());
    if (missing) {
      error.hidden = false;
      error.textContent = missing.message;
      missing.input.setAttribute('aria-invalid', 'true');
      missing.input.setAttribute('aria-describedby', error.id);
      missing.input.focus();
      return;
    }

    const data = new FormData(form);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const business = field('business');
    const category = field('category');
    const quantity = field('quantity');
    const city = field('city');
    const notes = field('notes');
    const { gclid } = getAdsAttribution();
    const lines = [
      'Halo Link Manekin, saya ingin meminta penawaran & cek ketersediaan.',
      `Nama / Toko: ${business}`,
      `Kategori: ${category}`,
      `Perkiraan Jumlah: ${quantity}`,
      `Kota Pengiriman: ${city}`,
    ];
    if (notes) lines.push(`Catatan: ${notes}`);
    if (gclid) lines.push(`Ref Iklan: ${gclid.slice(-8)}`);

    const url = whatsappUrl(lines.join('\n'), form.dataset.phone);
    pushWhatsAppLeadEvent({
      lead_source: 'inline_rfq_form',
      page_tag: form.dataset.pageTag || '',
      intent: form.dataset.intent || '',
      category,
      quantity,
      city,
    });
    openWhatsAppLead(url);
  });
});
