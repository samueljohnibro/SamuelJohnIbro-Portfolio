/**
 * Recursive Conditional Option Trees for All Services.
 *
 * Each service defines concise, plain-English option groups where selecting a choice
 * reveals follow-up sub-options (and level-3 options) ONLY where genuinely relevant.
 *
 * Pricing adjustments scale dynamically with each service's live compiled price:
 *   - `priceRatio`: fractional delta of the active package/base subtotal (e.g., 0.25 = +25%)
 *   - `priceDeltaMinor`: fixed USD minor-unit adjustment (cents), rounded cleanly
 * Both client UI and server-side checkout (`POST /api/orders`) run the exact same pure resolver.
 */

function roundOptionDeltaMinor(rawMinor, currency = 'USD') {
  const val = Math.round(Number(rawMinor || 0))
  if (val === 0) return 0
  const sign = val < 0 ? -1 : 1
  const absMajor = Math.abs(val) / 100
  const cur = String(currency || 'USD').toUpperCase()
  let step
  if (cur === 'NGN') step = absMajor < 20000 ? 1000 : 5000
  else if (cur === 'KES') step = absMajor < 5000 ? 250 : 1000
  else if (absMajor < 25) step = 1
  else if (absMajor < 150) step = 5
  else if (absMajor < 600) step = 10
  else step = 25
  return sign * Math.max(step, Math.round(absMajor / step) * step) * 100
}

export const SERVICE_OPTION_TREES = {
  /* ===================== 1. WEBSITES & WEB APPS ===================== */

  'svc-business-website': [
    {
      id: 'site-purpose',
      label: 'What will this website do?',
      mode: 'single',
      choices: [
        {
          id: 'company-portfolio',
          label: 'Company / Portfolio',
          note: 'Showcase services, work & contact',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'page-count',
              label: 'How many pages?',
              mode: 'single',
              choices: [
                { id: '1-3-pages', label: '1–3 pages', priceRatio: 0, defaultSelected: true },
                { id: '4-8-pages', label: '4–8 pages', priceRatio: 0.22 },
                { id: '9-plus-pages', label: '9–15+ pages', priceRatio: 0.45 },
              ],
            },
          ],
        },
        {
          id: 'booking-appointments',
          label: 'Bookings & Appointments',
          note: 'Calendar scheduling for clients',
          priceRatio: 0.2,
          children: [
            {
              id: 'booking-payment',
              label: 'Collect booking fees online?',
              mode: 'single',
              choices: [
                { id: 'free-booking', label: 'Free booking only', priceRatio: 0, defaultSelected: true },
                {
                  id: 'paid-booking',
                  label: 'Yes — collect deposit or fee',
                  priceRatio: 0.15,
                  children: [
                    {
                      id: 'booking-alerts',
                      label: 'Client reminders',
                      mode: 'single',
                      choices: [
                        { id: 'email-alerts', label: 'Email confirmations', priceRatio: 0, defaultSelected: true },
                        { id: 'email-whatsapp', label: 'Email + WhatsApp / SMS', priceRatio: 0.12 },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'launch-funnel',
          label: 'Product / Event Launch',
          note: 'High-converting landing & waitlist',
          priceRatio: 0.1,
        },
      ],
    },
    {
      id: 'content-readiness',
      label: 'Content & Branding',
      mode: 'single',
      choices: [
        { id: 'ready-content', label: 'I already have logo & text', priceRatio: 0, defaultSelected: true },
        { id: 'polish-copy', label: 'Help write & polish my wording', priceRatio: 0.15 },
        { id: 'full-brand-pack', label: 'Logo, colors & copy from scratch', priceRatio: 0.3 },
      ],
    },
    {
      id: 'site-extras',
      label: 'Optional Extras',
      mode: 'multi',
      choices: [
        { id: 'domain-email', label: 'Custom domain & business email setup', priceDeltaMinor: 4500 },
        { id: 'whatsapp-chat', label: 'WhatsApp / live chat button', priceDeltaMinor: 2500 },
        { id: 'blog-cms', label: 'Easy self-edit CMS / blog', priceRatio: 0.18 },
      ],
    },
  ],

  'svc-fullstack-webapp': [
    {
      id: 'app-model',
      label: 'What kind of web app?',
      mode: 'single',
      choices: [
        {
          id: 'saas-product',
          label: 'SaaS / Subscription App',
          note: 'User accounts & recurring plans',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'saas-billing',
              label: 'Billing setup',
              mode: 'single',
              choices: [
                { id: 'free-mvp', label: 'No billing yet (MVP)', priceRatio: 0, defaultSelected: true },
                { id: 'subscriptions', label: 'Subscriptions + customer portal', priceRatio: 0.22 },
              ],
            },
          ],
        },
        {
          id: 'marketplace',
          label: 'Marketplace / Multi-Vendor',
          note: 'Buyers, sellers & listings',
          priceRatio: 0.35,
          children: [
            {
              id: 'vendor-payouts',
              label: 'Seller workflow',
              mode: 'single',
              choices: [
                { id: 'manual-payout', label: 'Admin-approved payouts', priceRatio: 0, defaultSelected: true },
                { id: 'split-payout', label: 'Automated split payouts & KYC', priceRatio: 0.25 },
              ],
            },
          ],
        },
        {
          id: 'client-portal',
          label: 'Client / Operations Portal',
          note: 'Workflows, forms & dashboards',
          priceRatio: 0.05,
        },
      ],
    },
    {
      id: 'auth-security',
      label: 'Sign-In & Permissions',
      mode: 'single',
      choices: [
        { id: 'basic-auth', label: 'Email & password sign-in', priceRatio: 0, defaultSelected: true },
        {
          id: 'roles-sso',
          label: 'Google/Social login + Team Roles',
          priceRatio: 0.16,
          children: [
            {
              id: 'security-level',
              label: 'Extra protection',
              mode: 'single',
              choices: [
                { id: 'standard-sec', label: 'Standard security', priceRatio: 0, defaultSelected: true },
                { id: 'audit-2fa', label: '2FA + Admin audit logs', priceRatio: 0.12 },
              ],
            },
          ],
        },
      ],
    },
  ],

  'svc-ecommerce-store': [
    {
      id: 'store-type',
      label: 'What are you selling?',
      mode: 'single',
      choices: [
        {
          id: 'physical-goods',
          label: 'Physical Products',
          note: 'Inventory, cart & shipping',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'catalog-size',
              label: 'How many products?',
              mode: 'single',
              choices: [
                { id: 'up-to-25', label: 'Up to 25 products', priceRatio: 0, defaultSelected: true },
                { id: '25-150', label: '25–150 products', priceRatio: 0.2 },
                {
                  id: '150-plus',
                  label: '150+ products & variants',
                  priceRatio: 0.4,
                  children: [
                    {
                      id: 'shipping-rules',
                      label: 'Delivery & shipping setup',
                      mode: 'single',
                      choices: [
                        { id: 'flat-rate', label: 'Flat-rate / local zones', priceRatio: 0, defaultSelected: true },
                        { id: 'live-carrier', label: 'International zones + tracking', priceRatio: 0.15 },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'digital-goods',
          label: 'Digital Downloads / Courses',
          note: 'Instant delivery after payment',
          priceRatio: 0.05,
          children: [
            {
              id: 'digital-delivery',
              label: 'Download protection',
              mode: 'single',
              choices: [
                { id: 'timed-links', label: 'Secure email download links', priceRatio: 0, defaultSelected: true },
                { id: 'member-library', label: 'Customer login library & licenses', priceRatio: 0.2 },
              ],
            },
          ],
        },
        {
          id: 'service-bookings',
          label: 'Services & Packages',
          note: 'Deposits, milestones & invoices',
          priceRatio: 0,
        },
      ],
    },
    {
      id: 'payment-breadth',
      label: 'Payment Methods to Accept',
      mode: 'single',
      choices: [
        { id: 'cards-local', label: 'Cards & local transfers', priceRatio: 0, defaultSelected: true },
        {
          id: 'global-all',
          label: 'All Global (Cards + Bank + Mobile + PayPal + Crypto)',
          priceRatio: 0.22,
          children: [
            {
              id: 'multi-fx',
              label: 'Currencies',
              mode: 'single',
              choices: [
                { id: 'single-cur', label: 'Single currency', priceRatio: 0, defaultSelected: true },
                { id: 'multi-cur-fx', label: 'Multi-currency live conversion', priceRatio: 0.12 },
              ],
            },
          ],
        },
      ],
    },
  ],

  'svc-admin-portal': [
    {
      id: 'portal-focus',
      label: 'Main purpose of the dashboard',
      mode: 'single',
      choices: [
        { id: 'sales-crm', label: 'Leads, Clients & CRM', priceRatio: 0, defaultSelected: true },
        { id: 'inventory-ops', label: 'Inventory, Orders & Ops', priceRatio: 0.12 },
        {
          id: 'finance-analytics',
          label: 'Finance & KPI Reporting',
          priceRatio: 0.18,
          children: [
            {
              id: 'report-exports',
              label: 'Export formats',
              mode: 'single',
              choices: [
                { id: 'csv-only', label: 'CSV / Excel exports', priceRatio: 0, defaultSelected: true },
                { id: 'pdf-scheduled', label: 'Branded PDF + Scheduled email reports', priceRatio: 0.15 },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'team-access',
      label: 'Who will use it?',
      mode: 'single',
      choices: [
        { id: 'owner-only', label: 'Owner / 1–2 admins', priceRatio: 0, defaultSelected: true },
        { id: 'multi-role-staff', label: 'Multi-role staff & approval permissions', priceRatio: 0.22 },
      ],
    },
  ],

  'svc-speed-seo': [
    {
      id: 'site-platform',
      label: 'What is your site built with?',
      mode: 'single',
      choices: [
        { id: 'react-vite-next', label: 'React / Next.js / Vite', priceRatio: 0, defaultSelected: true },
        { id: 'wp-shopify', label: 'WordPress / Shopify / Wix', priceRatio: 0.08 },
        { id: 'custom-other', label: 'Custom / Not sure', priceRatio: 0.1 },
      ],
    },
    {
      id: 'boost-focus',
      label: 'What should we focus on?',
      mode: 'single',
      choices: [
        { id: 'speed-cwv', label: 'Page speed & Core Web Vitals', priceRatio: 0, defaultSelected: true },
        { id: 'google-seo', label: 'Google indexing, sitemap & rich SEO', priceRatio: 0 },
        {
          id: 'both-speed-seo',
          label: 'Both Speed + Full Technical SEO',
          priceRatio: 0.3,
          children: [
            {
              id: 'seo-followup',
              label: 'After-fix checkup',
              mode: 'single',
              choices: [
                { id: 'one-time', label: 'Before/After report', priceRatio: 0, defaultSelected: true },
                { id: '30d-monitor', label: '30-day ranking & speed checkup', priceRatio: 0.15 },
              ],
            },
          ],
        },
      ],
    },
  ],

  'svc-bug-fix-maintenance': [
    {
      id: 'care-type',
      label: 'What do you need help with?',
      mode: 'single',
      choices: [
        {
          id: 'urgent-bug',
          label: 'Fix Bugs / Broken Features',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'bug-urgency',
              label: 'How urgent is it?',
              mode: 'single',
              choices: [
                { id: 'standard-fix', label: 'Normal (2–3 days)', priceRatio: 0, defaultSelected: true },
                { id: 'priority-24h', label: 'Urgent (within 24 hours)', priceRatio: 0.35 },
              ],
            },
          ],
        },
        { id: 'new-feature', label: 'Add New Features / Upgrades', priceRatio: 0.2 },
        {
          id: 'monthly-care',
          label: 'Ongoing Monthly Care Plan',
          priceRatio: 0.25,
          children: [
            {
              id: 'care-sla',
              label: 'Response & backup level',
              mode: 'single',
              choices: [
                { id: 'standard-care', label: 'Weekly backups + updates', priceRatio: 0, defaultSelected: true },
                { id: 'priority-care', label: 'Daily backups + priority support', priceRatio: 0.25 },
              ],
            },
          ],
        },
      ],
    },
  ],

  /* ===================== 2. MOBILE & DESKTOP APPS ===================== */

  'svc-flutter-mobile-app': [
    {
      id: 'mobile-platforms',
      label: 'Which devices should it run on?',
      mode: 'single',
      choices: [
        { id: 'android-only', label: 'Android Only', priceRatio: 0 },
        {
          id: 'ios-and-android',
          label: 'Both iPhone (iOS) & Android',
          priceRatio: 0.2,
          defaultSelected: true,
          children: [
            {
              id: 'store-launch',
              label: 'App Store & Play Store Publishing',
              mode: 'single',
              choices: [
                { id: 'code-only', label: 'Hand over install builds & code', priceRatio: 0, defaultSelected: true },
                {
                  id: 'full-store-submit',
                  label: 'Publish to App Store & Google Play for me',
                  priceRatio: 0.14,
                  children: [
                    {
                      id: 'store-assets',
                      label: 'Store screenshots & listing copy',
                      mode: 'single',
                      choices: [
                        { id: 'basic-listing', label: 'I will provide screenshots', priceRatio: 0, defaultSelected: true },
                        { id: 'pro-listing', label: 'Design store screenshots & privacy policy', priceRatio: 0.08 },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'mobile-backend',
      label: 'App Backend & Data',
      mode: 'single',
      choices: [
        { id: 'existing-api', label: 'Connect to my existing backend / API', priceRatio: 0, defaultSelected: true },
        { id: 'build-backend', label: 'Build new cloud backend + database', priceRatio: 0.3 },
      ],
    },
    {
      id: 'mobile-features',
      label: 'Extra Capabilities',
      mode: 'multi',
      choices: [
        { id: 'push-notifs', label: 'Push notifications', priceDeltaMinor: 9000 },
        { id: 'offline-sync', label: 'Works offline & auto-syncs', priceRatio: 0.15 },
        { id: 'in-app-pay', label: 'In-app payments / subscriptions', priceRatio: 0.18 },
      ],
    },
  ],

  'svc-android-app': [
    {
      id: 'android-stack',
      label: 'Preferred technology',
      mode: 'single',
      choices: [
        { id: 'kotlin-modern', label: 'Modern Kotlin (Recommended)', priceRatio: 0, defaultSelected: true },
        { id: 'flutter-android', label: 'Flutter (easy to add iOS later)', priceRatio: 0 },
        { id: 'java-upgrade', label: 'Maintain / Upgrade existing Java app', priceRatio: 0.1 },
      ],
    },
    {
      id: 'android-release',
      label: 'How will users install it?',
      mode: 'single',
      choices: [
        { id: 'play-store', label: 'Google Play Store release', priceRatio: 0.1, defaultSelected: true },
        { id: 'private-apk', label: 'Private company APK / sideload', priceRatio: 0 },
      ],
    },
  ],

  'svc-desktop-pwa-app': [
    {
      id: 'desktop-format',
      label: 'App format',
      mode: 'single',
      choices: [
        { id: 'offline-pwa', label: 'Installable Offline Web App (PWA)', priceRatio: 0, defaultSelected: true },
        {
          id: 'native-desktop',
          label: 'Desktop Installer (Windows / Mac / Linux)',
          priceRatio: 0.25,
          children: [
            {
              id: 'desktop-os',
              label: 'Target systems',
              mode: 'single',
              choices: [
                { id: 'windows-only', label: 'Windows only', priceRatio: 0, defaultSelected: true },
                { id: 'win-mac', label: 'Windows + macOS', priceRatio: 0.18 },
                { id: 'all-os', label: 'Windows + macOS + Linux + Auto-updater', priceRatio: 0.3 },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'desktop-sync',
      label: 'Data storage',
      mode: 'single',
      choices: [
        { id: 'local-only', label: 'Stored locally on device (works offline)', priceRatio: 0, defaultSelected: true },
        { id: 'cloud-sync', label: 'Offline-first + Cloud sync across devices', priceRatio: 0.22 },
      ],
    },
  ],

  /* ===================== 3. CLOUD, APIS & DATABASES ===================== */

  'svc-cloud-setup-migration': [
    {
      id: 'cloud-provider',
      label: 'Target cloud platform',
      mode: 'single',
      choices: [
        { id: 'cloudflare', label: 'Cloudflare (Workers, Pages, D1, R2)', priceRatio: 0, defaultSelected: true },
        {
          id: 'aws-cloud',
          label: 'AWS (EC2, Lambda, S3, RDS, CloudFront)',
          priceRatio: 0.2,
          children: [
            {
              id: 'aws-ha',
              label: 'Reliability level',
              mode: 'single',
              choices: [
                { id: 'single-region', label: 'Standard cost-optimized setup', priceRatio: 0, defaultSelected: true },
                { id: 'multi-az', label: 'High-availability Multi-AZ + auto-scaling', priceRatio: 0.25 },
              ],
            },
          ],
        },
        { id: 'vercel-netlify', label: 'Vercel / Netlify / Supabase', priceRatio: 0 },
      ],
    },
    {
      id: 'cloud-work',
      label: 'Is this brand new or a migration?',
      mode: 'single',
      choices: [
        { id: 'fresh-setup', label: 'Brand-new deployment', priceRatio: 0, defaultSelected: true },
        {
          id: 'zero-downtime-mig',
          label: 'Move existing live app with zero downtime',
          priceRatio: 0.25,
          children: [
            {
              id: 'mig-data',
              label: 'Include database & DNS cutover?',
              mode: 'single',
              choices: [
                { id: 'app-dns', label: 'App + Domain / SSL only', priceRatio: 0, defaultSelected: true },
                { id: 'app-db-dns', label: 'App + Live Database + Domain / SSL', priceRatio: 0.2 },
              ],
            },
          ],
        },
      ],
    },
  ],

  'svc-backend-api': [
    {
      id: 'api-scope',
      label: 'What do you need built?',
      mode: 'single',
      choices: [
        { id: 'rest-api', label: 'Custom Backend & REST API', priceRatio: 0, defaultSelected: true },
        {
          id: 'payment-webhooks',
          label: 'Payment Gateway & Webhook Integration',
          priceRatio: 0.1,
          children: [
            {
              id: 'payment-gateways',
              label: 'Which payment providers?',
              mode: 'multi',
              choices: [
                { id: 'gw-stripe', label: 'Stripe (Global Cards / Apple Pay)', priceRatio: 0 },
                { id: 'gw-paystack', label: 'Paystack / Flutterwave (Africa)', priceRatio: 0.08 },
                { id: 'gw-paypal', label: 'PayPal', priceRatio: 0.08 },
                { id: 'gw-crypto', label: 'Crypto (Coinbase / NOWPayments)', priceRatio: 0.1 },
              ],
            },
          ],
        },
        { id: 'third-party-sync', label: 'Connect 3rd-party APIs & Webhooks', priceRatio: 0.05 },
      ],
    },
    {
      id: 'api-docs',
      label: 'Documentation & Hardening',
      mode: 'multi',
      choices: [
        { id: 'swagger-docs', label: 'Interactive API docs (OpenAPI)', priceDeltaMinor: 5000 },
        { id: 'rate-limiting', label: 'Rate limiting & abuse protection', priceDeltaMinor: 4500 },
      ],
    },
  ],

  'svc-database-design': [
    {
      id: 'db-engine',
      label: 'Database engine',
      mode: 'single',
      choices: [
        { id: 'postgres', label: 'PostgreSQL / Supabase', priceRatio: 0, defaultSelected: true },
        { id: 'd1-sqlite', label: 'Cloudflare D1 / SQLite', priceRatio: 0 },
        { id: 'mysql-mongo', label: 'MySQL / MongoDB / Firestore', priceRatio: 0.05 },
      ],
    },
    {
      id: 'db-task',
      label: 'What do you need done?',
      mode: 'single',
      choices: [
        { id: 'schema-design', label: 'Clean schema design & indexes', priceRatio: 0, defaultSelected: true },
        { id: 'query-speed', label: 'Speed up slow queries', priceRatio: 0.12 },
        {
          id: 'data-migration',
          label: 'Migrate & clean existing data',
          priceRatio: 0.25,
          children: [
            {
              id: 'data-size',
              label: 'Approximate records',
              mode: 'single',
              choices: [
                { id: 'under-100k', label: 'Under 100k rows', priceRatio: 0, defaultSelected: true },
                { id: 'over-100k', label: '100k+ rows + verified backup rollback', priceRatio: 0.2 },
              ],
            },
          ],
        },
      ],
    },
  ],

  'svc-devops-cicd': [
    {
      id: 'pipeline-type',
      label: 'Deployment setup',
      mode: 'single',
      choices: [
        { id: 'gh-actions', label: 'GitHub Actions auto-deploy', priceRatio: 0, defaultSelected: true },
        { id: 'docker-cloud', label: 'Docker containers + cloud pipeline', priceRatio: 0.2 },
        {
          id: 'multi-env',
          label: 'Staging + Production + Preview URLs',
          priceRatio: 0.3,
          children: [
            {
              id: 'rollback-alerts',
              label: 'Safety nets',
              mode: 'single',
              choices: [
                { id: 'basic-checks', label: 'Auto lint & test gate', priceRatio: 0, defaultSelected: true },
                { id: 'full-rollback', label: 'Health checks + instant rollback + alerts', priceRatio: 0.18 },
              ],
            },
          ],
        },
      ],
    },
  ],

  'svc-cloud-cost-audit': [
    {
      id: 'audit-cloud',
      label: 'Which cloud bill is too high?',
      mode: 'single',
      choices: [
        { id: 'aws-bill', label: 'AWS', priceRatio: 0, defaultSelected: true },
        { id: 'serverless-bill', label: 'Cloudflare / Vercel / Firebase', priceRatio: 0 },
        { id: 'multi-cloud-bill', label: 'Multiple providers', priceRatio: 0.2 },
      ],
    },
    {
      id: 'audit-depth',
      label: 'How hands-on should I be?',
      mode: 'single',
      choices: [
        { id: 'report-plan', label: 'Detailed savings report & action plan', priceRatio: 0, defaultSelected: true },
        { id: 'hands-on-fix', label: 'Audit + implement the fixes for you', priceRatio: 0.45 },
      ],
    },
  ],

  /* ===================== 4. AI, AUTOMATION & MEDIA ===================== */

  'svc-ai-assistant-integration': [
    {
      id: 'ai-usecase',
      label: 'What should the AI do?',
      mode: 'single',
      choices: [
        {
          id: 'support-chatbot',
          label: 'Website / Customer Support Assistant',
          note: 'Answers using your business info',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'knowledge-src',
              label: 'What should it learn from?',
              mode: 'single',
              choices: [
                { id: 'faqs-pages', label: 'Website pages & FAQs', priceRatio: 0, defaultSelected: true },
                {
                  id: 'docs-rag',
                  label: 'PDFs, catalogs & live database (RAG)',
                  priceRatio: 0.28,
                  children: [
                    {
                      id: 'human-handoff',
                      label: 'When unsure, should it notify you?',
                      mode: 'single',
                      choices: [
                        { id: 'email-ticket', label: 'Capture lead & email summary', priceRatio: 0, defaultSelected: true },
                        { id: 'live-escalation', label: 'Instant WhatsApp / CRM handoff', priceRatio: 0.15 },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { id: 'internal-copilot', label: 'Internal Document / Workflow Copilot', priceRatio: 0.15 },
        { id: 'multimodal-ai', label: 'Image, PDF or Voice AI Processing', priceRatio: 0.25 },
      ],
    },
    {
      id: 'ai-provider',
      label: 'AI model provider',
      mode: 'single',
      choices: [
        { id: 'gemini-or-openai', label: 'Google Gemini or OpenAI', priceRatio: 0, defaultSelected: true },
        { id: 'multi-failover', label: 'Multi-provider auto-failover (zero downtime)', priceRatio: 0.18 },
      ],
    },
  ],

  'svc-ai-media-restoration': [
    {
      id: 'media-type',
      label: 'What kind of media needs work?',
      mode: 'single',
      choices: [
        {
          id: 'photo-restore',
          label: 'Old, Blurry or Damaged Photos',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'photo-batch',
              label: 'How many photos?',
              mode: 'single',
              choices: [
                { id: '1-5-photos', label: '1–5 photos', priceRatio: 0, defaultSelected: true },
                { id: '6-25-photos', label: '6–25 photos', priceRatio: 0.35 },
                { id: '25-plus-photos', label: '25–100+ photo archive', priceRatio: 0.75 },
              ],
            },
            {
              id: 'photo-options',
              label: 'Enhancements',
              mode: 'multi',
              choices: [
                { id: 'colorize', label: 'Colorize black & white', priceDeltaMinor: 2000 },
                { id: '4k-print', label: '4K print-ready upscale', priceDeltaMinor: 2000 },
              ],
            },
          ],
        },
        {
          id: 'video-enhance',
          label: 'Video Restoration & Upscaling',
          priceRatio: 0.25,
          children: [
            {
              id: 'video-length',
              label: 'Total video length',
              mode: 'single',
              choices: [
                { id: 'under-3m', label: 'Up to 3 minutes', priceRatio: 0, defaultSelected: true },
                { id: '3-15m', label: '3–15 minutes', priceRatio: 0.35 },
                { id: '15-plus-m', label: '15–60 minutes', priceRatio: 0.7 },
              ],
            },
            {
              id: 'video-boost',
              label: 'Extra polish',
              mode: 'multi',
              choices: [
                { id: '60fps', label: 'Smooth 60fps motion boost', priceDeltaMinor: 3500 },
                { id: 'audio-denoise', label: 'Clean background audio noise', priceDeltaMinor: 2500 },
              ],
            },
          ],
        },
        {
          id: 'custom-media-app',
          label: 'Build a Custom AI Media Web Tool',
          note: 'Like DF1 — upload & enhance automatically',
          priceRatio: 0.8,
        },
      ],
    },
  ],

  'svc-python-automation': [
    {
      id: 'auto-kind',
      label: 'What repetitive task should we automate?',
      mode: 'single',
      choices: [
        {
          id: 'web-scraping',
          label: 'Data Collection / Web Scraping',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'export-dest',
              label: 'Where should the data go?',
              mode: 'single',
              choices: [
                { id: 'csv-excel', label: 'Excel / CSV file', priceRatio: 0, defaultSelected: true },
                { id: 'sheets-db', label: 'Live Google Sheets / Database sync', priceRatio: 0.2 },
              ],
            },
          ],
        },
        { id: 'file-reports', label: 'PDF, Excel & Email Report Automation', priceRatio: 0.05 },
        { id: 'api-bot', label: 'Scheduled Bot / Multi-App Sync', priceRatio: 0.18 },
      ],
    },
    {
      id: 'auto-hosting',
      label: 'Where should it run?',
      mode: 'single',
      choices: [
        { id: 'local-script', label: 'Run on my computer (1-click script)', priceRatio: 0, defaultSelected: true },
        { id: 'cloud-247', label: 'Run automatically in the cloud 24/7', priceRatio: 0.25 },
      ],
    },
  ],

  'svc-ai-evaluation': [
    {
      id: 'eval-target',
      label: 'What are we evaluating?',
      mode: 'single',
      choices: [
        { id: 'prompt-accuracy', label: 'Prompt Quality & Hallucination Reduction', priceRatio: 0, defaultSelected: true },
        { id: 'safety-guardrails', label: 'AI Safety & Policy Guardrails', priceRatio: 0.15 },
        { id: 'model-benchmark', label: 'Compare Models (Gemini vs GPT vs Claude)', priceRatio: 0.2 },
      ],
    },
    {
      id: 'eval-output',
      label: 'Deliverable',
      mode: 'single',
      choices: [
        { id: 'scorecard-prompts', label: 'Audit scorecard + upgraded prompts', priceRatio: 0, defaultSelected: true },
        { id: 'automated-harness', label: 'Automated evaluation test suite in code', priceRatio: 0.35 },
      ],
    },
  ],

  'svc-data-analytics-ml': [
    {
      id: 'data-goal',
      label: 'What outcome do you want?',
      mode: 'single',
      choices: [
        {
          id: 'kpi-dashboard',
          label: 'Interactive Business / KPI Dashboard',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'data-source',
              label: 'Where does your data live?',
              mode: 'single',
              choices: [
                { id: 'spreadsheets', label: 'Excel / CSV / Google Sheets', priceRatio: 0, defaultSelected: true },
                { id: 'live-sql-api', label: 'Live SQL Database or API', priceRatio: 0.2 },
              ],
            },
          ],
        },
        { id: 'insights-report', label: 'Data Cleaning & Insights Report', priceRatio: 0 },
        { id: 'ml-prototype', label: 'Predictive / Machine Learning Prototype', priceRatio: 0.35 },
      ],
    },
  ],

  /* ===================== 5. TESTING, QA & SECURITY ===================== */

  'svc-qa-testing': [
    {
      id: 'qa-target',
      label: 'What should I test?',
      mode: 'single',
      choices: [
        { id: 'qa-web', label: 'Website / Web App', priceRatio: 0, defaultSelected: true },
        {
          id: 'qa-mobile',
          label: 'Mobile App (Android / iOS)',
          priceRatio: 0.15,
          children: [
            {
              id: 'qa-devices',
              label: 'Device coverage',
              mode: 'single',
              choices: [
                { id: 'single-os', label: 'Android OR iOS', priceRatio: 0, defaultSelected: true },
                { id: 'both-os', label: 'Both Android & iOS screens', priceRatio: 0.18 },
              ],
            },
          ],
        },
        { id: 'qa-checkout', label: 'Payments, Forms & User Flows', priceRatio: 0.1 },
      ],
    },
    {
      id: 'qa-retest',
      label: 'Retesting after fixes',
      mode: 'single',
      choices: [
        { id: 'report-only', label: 'Detailed bug report + screen recordings', priceRatio: 0, defaultSelected: true },
        { id: 'report-retest', label: 'Include full verification retest after fixes', priceRatio: 0.2 },
      ],
    },
  ],

  'svc-automated-testing': [
    {
      id: 'test-layer',
      label: 'Which tests do you need?',
      mode: 'single',
      choices: [
        { id: 'unit-api', label: 'Unit & Backend API Tests (Vitest / Jest)', priceRatio: 0, defaultSelected: true },
        { id: 'e2e-browser', label: 'Full Browser User-Flow Tests (Playwright)', priceRatio: 0.22 },
        { id: 'full-pyramid', label: 'Complete Unit + API + Browser + CI Gate', priceRatio: 0.4 },
      ],
    },
  ],

  'svc-cybersecurity-audit': [
    {
      id: 'sec-scope',
      label: 'What are we securing?',
      mode: 'single',
      choices: [
        { id: 'sec-web-auth', label: 'Website, Logins & Data Privacy', priceRatio: 0, defaultSelected: true },
        {
          id: 'sec-api-cloud',
          label: 'APIs, Payments & Cloud IAM / Firewall',
          priceRatio: 0.2,
          children: [
            {
              id: 'sec-waf',
              label: 'Cloudflare WAF & DDoS rules',
              mode: 'single',
              choices: [
                { id: 'audit-only', label: 'Check & recommend rules', priceRatio: 0, defaultSelected: true },
                { id: 'configure-waf', label: 'Configure WAF, CSP & rate limits live', priceRatio: 0.18 },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'sec-remediation',
      label: 'After the audit',
      mode: 'single',
      choices: [
        { id: 'sec-report', label: 'Prioritized Security Report', priceRatio: 0, defaultSelected: true },
        { id: 'sec-fix-retest', label: 'Hands-on vulnerability fixes + retest', priceRatio: 0.45 },
      ],
    },
  ],

  /* ===================== 6. DESIGN & DIGITAL GROWTH ===================== */

  'svc-ui-ux-design': [
    {
      id: 'design-type',
      label: 'What are we designing?',
      mode: 'single',
      choices: [
        { id: 'new-product-ui', label: 'Brand-New Website or App UI', priceRatio: 0, defaultSelected: true },
        { id: 'modern-redesign', label: 'Modern Redesign of Existing Site/App', priceRatio: 0.05 },
        { id: 'design-system', label: 'Design System + Interactive Prototype', priceRatio: 0.25 },
      ],
    },
    {
      id: 'screen-count',
      label: 'How many screens / views?',
      mode: 'single',
      choices: [
        { id: '1-5-screens', label: '1–5 screens', priceRatio: 0, defaultSelected: true },
        { id: '6-12-screens', label: '6–12 screens', priceRatio: 0.28 },
        { id: '13-plus-screens', label: '13+ full product screens + dev handoff', priceRatio: 0.55 },
      ],
    },
  ],

  'svc-digital-marketing-seo': [
    {
      id: 'growth-focus',
      label: 'Where do you want to grow?',
      mode: 'single',
      choices: [
        { id: 'google-seo', label: 'Google Search & Indexing Setup', priceRatio: 0, defaultSelected: true },
        { id: 'social-launch', label: 'Social Media Profiles & Launch Kit', priceRatio: 0.1 },
        {
          id: 'full-growth',
          label: 'Full Funnel (SEO + Analytics + Ad Tracking)',
          priceRatio: 0.3,
          children: [
            {
              id: 'tracking-pixels',
              label: 'Analytics & conversion setup',
              mode: 'single',
              choices: [
                { id: 'ga4-gsc', label: 'Google Analytics + Search Console', priceRatio: 0, defaultSelected: true },
                { id: 'multi-pixel', label: 'GA4 + Meta / TikTok Conversion Pixels', priceRatio: 0.15 },
              ],
            },
          ],
        },
      ],
    },
  ],

  /* ===================== 7. TRAINING, ADVICE & IT HELP ===================== */

  'svc-corporate-training': [
    {
      id: 'training-track',
      label: 'Training focus',
      mode: 'single',
      choices: [
        { id: 'aws-cloud-track', label: 'AWS & Cloud Architecture', priceRatio: 0, defaultSelected: true },
        { id: 'web-mobile-track', label: 'Full-Stack Web / Mobile Engineering', priceRatio: 0 },
        { id: 'ai-dev-track', label: 'Practical AI & Team Productivity', priceRatio: 0.05 },
      ],
    },
    {
      id: 'team-size',
      label: 'Team size & format',
      mode: 'single',
      choices: [
        { id: 'small-team', label: 'Up to 10 people (Live workshop)', priceRatio: 0, defaultSelected: true },
        { id: 'mid-team', label: '11–25 people + hands-on labs', priceRatio: 0.3 },
        { id: 'large-org', label: '25+ people + custom curriculum & recordings', priceRatio: 0.6 },
      ],
    },
  ],

  'svc-coding-mentorship': [
    {
      id: 'tutor-topic',
      label: 'What do you want to learn?',
      mode: 'single',
      choices: [
        { id: 'topic-python', label: 'Python & Automation', priceRatio: 0, defaultSelected: true },
        { id: 'topic-web', label: 'JavaScript / React / Web Dev', priceRatio: 0 },
        { id: 'topic-flutter', label: 'Flutter / Dart / Mobile', priceRatio: 0 },
        { id: 'topic-aws', label: 'AWS & Cloud Certifications', priceRatio: 0.08 },
        { id: 'topic-java-cpp', label: 'Java / Kotlin / C++', priceRatio: 0 },
      ],
    },
    {
      id: 'tutor-level',
      label: 'Your current level',
      mode: 'single',
      choices: [
        { id: 'complete-beginner', label: 'Complete beginner (step-by-step)', priceRatio: 0, defaultSelected: true },
        { id: 'project-help', label: 'Intermediate / Live project help', priceRatio: 0 },
        { id: 'exam-interview', label: 'Exam / AWS cert / Job interview prep', priceRatio: 0.1 },
      ],
    },
    {
      id: 'session-pack',
      label: 'Session bundle',
      mode: 'single',
      choices: [
        { id: 'single-1hr', label: 'Single 1-hour session', priceRatio: 0, defaultSelected: true },
        { id: 'pack-4', label: '4-Session Pack (save ~12%)', priceRatio: 2.5 },
        { id: 'pack-8', label: '8-Session Mentorship + WhatsApp Q&A', priceRatio: 5.0 },
      ],
    },
  ],

  'svc-tech-consultation': [
    {
      id: 'consult-goal',
      label: 'What are we planning together?',
      mode: 'single',
      choices: [
        { id: 'mvp-roadmap', label: 'Turn my idea into a clear build plan', priceRatio: 0, defaultSelected: true },
        { id: 'arch-review', label: 'Review my existing app / architecture', priceRatio: 0.1 },
        { id: 'budget-hiring', label: 'Tech stack, cost & hiring strategy', priceRatio: 0 },
      ],
    },
    {
      id: 'consult-output',
      label: 'What would you like after the call?',
      mode: 'single',
      choices: [
        { id: 'call-notes', label: 'Live video call + summary notes', priceRatio: 0, defaultSelected: true },
        { id: 'written-blueprint', label: 'Call + Written MVP Blueprint & Budget Breakdown', priceRatio: 0.45 },
      ],
    },
  ],

  'svc-it-tech-support': [
    {
      id: 'it-issue',
      label: 'What do you need fixed or set up?',
      mode: 'single',
      choices: [
        {
          id: 'email-domain',
          label: 'Business Email & Custom Domain',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'mail-provider',
              label: 'Email provider',
              mode: 'single',
              choices: [
                { id: 'gworkspace', label: 'Google Workspace (Gmail for business)', priceRatio: 0, defaultSelected: true },
                { id: 'zoho-m365', label: 'Zoho Mail / Microsoft 365 / Cloudflare Routing', priceRatio: 0 },
              ],
            },
          ],
        },
        { id: 'device-software', label: 'Computer / Software Setup & Cleanup', priceRatio: 0 },
        { id: 'remote-rescue', label: 'Live Remote Troubleshooting Session', priceRatio: 0.1 },
      ],
    },
    {
      id: 'it-speed',
      label: 'Turnaround',
      mode: 'single',
      choices: [
        { id: 'standard-it', label: 'Standard (24–48 hrs)', priceRatio: 0, defaultSelected: true },
        { id: 'same-day-it', label: 'Same-day priority', priceRatio: 0.35 },
      ],
    },
  ],

  /* ===================== 8. MUSIC, AUDIO & CREATIVE ===================== */

  'svc-beat-production': [
    {
      id: 'beat-vibe',
      label: 'Genre / Vibe',
      mode: 'single',
      choices: [
        { id: 'afrobeats', label: 'Afrobeats / Afro-fusion / Amapiano', priceRatio: 0, defaultSelected: true },
        { id: 'hiphop-trap', label: 'Hip-Hop / Trap / Drill', priceRatio: 0 },
        { id: 'rnb-pop', label: 'R&B / Pop / Soul / Cinematic', priceRatio: 0 },
      ],
    },
    {
      id: 'beat-license',
      label: 'Usage rights & files',
      mode: 'single',
      choices: [
        { id: 'wav-lease', label: 'Non-Exclusive WAV Lease (streaming ready)', priceRatio: 0, defaultSelected: true },
        {
          id: 'exclusive-rights',
          label: 'Exclusive Full Rights (100% yours)',
          priceRatio: 0.65,
          children: [
            {
              id: 'exclusive-deliverables',
              label: 'Studio deliverables',
              mode: 'multi',
              choices: [
                { id: 'trackout-stems', label: 'Separated Trackout Stems (WAV)', priceRatio: 0.15 },
                { id: 'vocal-mix-addon', label: 'Add mixing for your recorded vocals', priceRatio: 0.25 },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'beat-turnaround',
      label: 'Delivery speed',
      mode: 'single',
      choices: [
        { id: 'standard-beat', label: 'Standard (4–5 days)', priceRatio: 0, defaultSelected: true },
        { id: 'rush-48h', label: '48-Hour Rush Delivery', priceRatio: 0.3 },
      ],
    },
  ],

  'svc-audio-mixing-mastering': [
    {
      id: 'audio-project',
      label: 'What are we mixing or cleaning?',
      mode: 'single',
      choices: [
        {
          id: 'song-mix',
          label: 'Full Song (Vocals + Beat)',
          priceRatio: 0,
          defaultSelected: true,
          children: [
            {
              id: 'track-count',
              label: 'How many vocal/instrument stems?',
              mode: 'single',
              choices: [
                { id: '2-track-vocals', label: '2-Track Beat + Lead/Adlib Vocals', priceRatio: 0, defaultSelected: true },
                { id: 'full-stems', label: 'Full Trackout Stems (10–35 tracks)', priceRatio: 0.35 },
              ],
            },
            {
              id: 'song-master',
              label: 'Include radio/Spotify mastering?',
              mode: 'single',
              choices: [
                { id: 'mix-and-master', label: 'Yes — Mix + Master ready to release', priceRatio: 0.15, defaultSelected: true },
                { id: 'mix-only', label: 'Mixing only', priceRatio: 0 },
              ],
            },
          ],
        },
        {
          id: 'podcast-cleanup',
          label: 'Podcast / YouTube / Voice Cleanup',
          priceRatio: -0.1,
          children: [
            {
              id: 'episode-length',
              label: 'Recording length',
              mode: 'single',
              choices: [
                { id: 'under-20m', label: 'Up to 20 mins', priceRatio: 0, defaultSelected: true },
                { id: '20-60m', label: '20–60 mins', priceRatio: 0.25 },
                { id: '60-plus-m', label: '60+ mins + intro/outro assembly', priceRatio: 0.5 },
              ],
            },
          ],
        },
        { id: 'mastering-only', label: 'Mastering Only (already mixed)', priceRatio: -0.25 },
      ],
    },
  ],

  'svc-artist-website-beatstore': [
    {
      id: 'artist-need',
      label: 'What kind of music site do you need?',
      mode: 'single',
      choices: [
        { id: 'artist-epk', label: 'Artist Portfolio, Releases & EPK', priceRatio: 0, defaultSelected: true },
        {
          id: 'beat-store',
          label: 'Beat Store with Instant Licensing',
          priceRatio: 0.25,
          children: [
            {
              id: 'beatstore-payments',
              label: 'Checkout & automatic file delivery',
              mode: 'single',
              choices: [
                { id: 'basic-checkout', label: 'Instant MP3/WAV delivery + Cards/PayPal', priceRatio: 0, defaultSelected: true },
                { id: 'full-licensing', label: 'Multi-tier contracts + Global Cards/Mobile/Crypto', priceRatio: 0.2 },
              ],
            },
          ],
        },
        { id: 'full-brand-hub', label: 'Full Artist Hub (Music + Merch + Bookings)', priceRatio: 0.35 },
      ],
    },
  ],
}

const GENERIC_FALLBACK_TREE = [
  {
    id: 'delivery-speed',
    label: 'Preferred pace',
    mode: 'single',
    choices: [
      { id: 'standard-pace', label: 'Standard timeline', priceRatio: 0, defaultSelected: true },
      { id: 'priority-pace', label: 'Priority fast-track', priceRatio: 0.25 },
    ],
  },
]

/**
 * Resolve the option tree for any service (DB override > curated seed tree > fallback).
 */
export function getServiceOptionTree(service) {
  if (!service) return []
  if (Array.isArray(service.optionGroups) && service.optionGroups.length > 0) {
    return service.optionGroups
  }
  if (service.id && SERVICE_OPTION_TREES[service.id]) {
    return SERVICE_OPTION_TREES[service.id]
  }
  if (service.slug) {
    const bySlug = Object.entries(SERVICE_OPTION_TREES).find(([k]) =>
      k.replace(/^svc-/, '') === service.slug
    )
    if (bySlug) return bySlug[1]
  }
  return GENERIC_FALLBACK_TREE
}

/**
 * Build default selections for every reachable group in an option tree.
 */
export function buildDefaultOptionSelections(optionGroups = []) {
  const selections = {}
  const walk = (groups) => {
    for (const group of groups || []) {
      const choices = Array.isArray(group.choices) ? group.choices : []
      if (choices.length === 0) continue
      if (group.mode === 'multi') {
        const defaults = choices.filter((c) => c.defaultSelected).map((c) => c.id)
        selections[group.id] = defaults
        for (const c of choices) {
          if (defaults.includes(c.id) && Array.isArray(c.children)) {
            walk(c.children)
          }
        }
      } else {
        const picked = choices.find((c) => c.defaultSelected) || choices[0]
        if (picked) {
          selections[group.id] = picked.id
          if (Array.isArray(picked.children)) {
            walk(picked.children)
          }
        }
      }
    }
  }
  walk(optionGroups)
  return selections
}

/**
 * Compute single choice delta in minor units against the active package/base subtotal.
 */
export function computeChoiceDeltaMinor(choice, baseSubtotalMinor = 0, currency = 'USD') {
  if (!choice) return 0
  let raw = 0
  if (Number(choice.priceRatio || 0) !== 0 && Number(baseSubtotalMinor || 0) > 0) {
    raw += Math.round(Number(baseSubtotalMinor) * Number(choice.priceRatio))
  }
  if (Number(choice.priceDeltaMinor || 0) !== 0) {
    raw += Math.round(Number(choice.priceDeltaMinor))
  }
  if (raw === 0) return 0
  return roundOptionDeltaMinor(raw, currency)
}

/**
 * Pure deterministic resolver for active nested option branches.
 * Automatically ignores selections belonging to inactive/hidden branches so
 * switching a parent choice NEVER causes ghost charges.
 */
export function resolveActiveOptionNodes(
  optionGroups = [],
  selections = {},
  baseSubtotalMinor = 0,
  currency = 'USD'
) {
  const safeSelections = selections && typeof selections === 'object' ? selections : {}
  const selectedDetails = []
  const optionLineItems = []
  let optionTotalMinor = 0

  const walk = (groups, depth = 0, parentTrail = []) => {
    const resolved = []
    for (const group of groups || []) {
      const choices = Array.isArray(group.choices) ? group.choices : []
      if (choices.length === 0) continue

      const mode = group.mode === 'multi' ? 'multi' : 'single'
      const rawSel = safeSelections[group.id]
      let activeChoiceIds = []

      if (mode === 'multi') {
        const arr = Array.isArray(rawSel) ? rawSel : []
        activeChoiceIds = choices.filter((c) => arr.includes(c.id)).map((c) => c.id)
      } else {
        const matched =
          choices.find((c) => c.id === rawSel) ||
          choices.find((c) => c.defaultSelected) ||
          choices[0]
        if (matched) activeChoiceIds = [matched.id]
      }

      const activeChoices = choices.filter((c) => activeChoiceIds.includes(c.id))
      const childResolved = []

      for (const choice of activeChoices) {
        const deltaMinor = computeChoiceDeltaMinor(choice, baseSubtotalMinor, currency)
        const pathLabels = [...parentTrail, choice.label]
        selectedDetails.push({
          groupId: group.id,
          groupLabel: group.label,
          choiceId: choice.id,
          choiceLabel: choice.label,
          depth,
          pathLabels,
          deltaMinor,
        })

        if (deltaMinor !== 0) {
          optionTotalMinor += deltaMinor
          optionLineItems.push({
            itemType: 'option',
            sourceId: `${group.id}:${choice.id}`,
            title: `${group.label}: ${choice.label}`,
            description: pathLabels.join(' → '),
            quantity: 1,
            unitPriceMinor: deltaMinor,
            lineTotalMinor: deltaMinor,
          })
        }

        if (Array.isArray(choice.children) && choice.children.length > 0) {
          const kids = walk(choice.children, depth + 1, pathLabels)
          childResolved.push(...kids)
        }
      }

      resolved.push({
        ...group,
        mode,
        depth,
        activeChoiceIds,
        choices: choices.map((c) => ({
          ...c,
          computedDeltaMinor: computeChoiceDeltaMinor(c, baseSubtotalMinor, currency),
          hasChildren: Array.isArray(c.children) && c.children.length > 0,
        })),
        activeChildren: childResolved,
      })
    }
    return resolved
  }

  const activeGroups = walk(optionGroups, 0, [])

  // Floor adjustment so negative deltas never pull total below 25% of base
  const minDelta = baseSubtotalMinor > 0 ? -Math.round(baseSubtotalMinor * 0.5) : 0
  if (optionTotalMinor < minDelta) {
    optionTotalMinor = minDelta
  }

  return {
    activeGroups,
    selectedDetails,
    optionTotalMinor,
    optionLineItems,
    summaryText: selectedDetails.map((d) => d.choiceLabel).join(' · '),
  }
}

/**
 * Flatten the currently active nested option tree depth-first into an ordered sequence
 * of one-question-at-a-time wizard steps. Only active branches appear, so sub-questions
 * dynamically enter/leave the sequence based on the user's choices.
 */
export function flattenActiveOptionSteps(activeGroups = [], parentChoiceLabel = '') {
  const steps = []
  for (const group of activeGroups || []) {
    steps.push({
      kind: 'option',
      id: `opt-${group.id}`,
      group,
      parentChoiceLabel,
    })
    if (Array.isArray(group.activeChildren) && group.activeChildren.length > 0) {
      const primaryActive = group.choices.find((c) => group.activeChoiceIds.includes(c.id))
      steps.push(
        ...flattenActiveOptionSteps(
          group.activeChildren,
          primaryActive?.label || parentChoiceLabel
        )
      )
    }
  }
  return steps
}

/**
 * Format selected option details into a clean multi-line summary for quotes & emails.
 */
export function formatSelectedOptionsSummary(selectedDetails = []) {
  if (!Array.isArray(selectedDetails) || selectedDetails.length === 0) return ''
  return selectedDetails
    .map((d) => `${'  '.repeat(d.depth || 0)}• ${d.groupLabel}: ${d.choiceLabel}`)
    .join('\n')
}
