# Design system

MedicineMap should feel clear and practical. Use a neutral interface, descriptive headings, a high-contrast teal primary action, and focused color for stock status. Make the exact medicine product, branch, and reporting time easy to scan.

## Tokens

The React layouts share semantic CSS variables with Tailwind and shadcn/ui. Distinct Lucide icons and visible labels identify each availability state in both appearances.

| Token | Light appearance |
| --- | --- |
| Canvas and surface | `#F6F9FA` and `#FFFFFF` |
| Text and muted text | `#123D36` and `#475569` |
| Divider and interactive border | `#D9E5E2` and `#64748B` |
| Primary button | `#087F73` with white text |
| Focus outline | `#1D4ED8` with an offset |
| Available | `#16A34A` accent, `#14532D` text on `#DCF6E4` |
| Low stock | `#D97706` accent, `#783E08` text on `#FFF0D6` |
| Out of Stock | `#891B28` on `#FEE6E6` |
| Unconfirmed | `#3D4C54` on `#E7EBED` |
| Typography | Self-hosted variable Inter, system sans-serif fallback, 16 px base, 1.5 body line height |
| Spacing | 4, 8, 12, 16, 24, 32, and 48 px |
| Corners | 8 px controls and 12 px cards |

The Appearance control in each header offers System, Light, and Dark. System follows the device setting. Explicit choices are saved in the current browser and shared across public, sign-in, pharmacy, and administrator routes. Dark appearance uses a deep teal canvas with lighter text, controls, and status accents. Map imagery comes from the configured tile provider and keeps its original colors.

## Layout by interface

The public website uses a shared wordmark, navigation, footer, and illustrative street map. The two dashboard shells use a persistent desktop sidebar and a modal menu on mobile. The sign-in layout uses a centered content area. Product and workspace routes display a placeholder label until their workflows ship.

Open `/design-system` for interactive component examples. The low-stock badge is available for private workspace designs. The public homepage explains the three reported public states. See `/medicines`, `/pharmacies`, `/pharmacy`, `/admin`, and `/auth/sign-in` to review the route layouts.

| Interface | Mobile | Tablet and desktop |
| --- | --- | --- |
| Customer website | Search, product selection, and result list first. Keep an inline or separately toggled map. | Use a list and map side by side when space allows, with shared branch selection and pagination. |
| Pharmacy portal | Branch selector stays near the top. Report rows become stacked entries with labeled status controls. | Use persistent navigation and a compact table with medicine identity, current state, last report time, and update action. |
| Administrator dashboard | Use compact navigation, stacked filters, and readable summaries with explicit review actions. | Use sidebar navigation, filterable review queues, and a clear detail view with decision history. |

At widths up to 960 CSS pixels, the header uses compact navigation. On larger screens, opening the map places it beside the branch cards. On narrow screens, the opened map stacks above the cards. The home page keeps the finder close to the top on phones. Check both appearances at representative widths of 320, 768, 1280, and 1920 CSS pixels and at 200% zoom. Prevent maps and wide tables from causing page-wide horizontal scrolling. Keep the customer results list usable when tiles fail or location is denied.

## Components, states, and content

- Build shared search input, medicine result, branch card, status badge, timestamp, form field, confirmation dialog, empty state, and feedback components.
- Show the exact product name, strength, and dosage form. Offer nearby search only after a user action and explain the fallback if location fails.
- Use the visible labels **Available**, **Out of Stock**, and **Unconfirmed** with text alongside any icon or color. Label fictional branches **Demo** in every public view that shows them.
- Show report time with a local timestamp and timezone label. For expired reports, explain that the last report is too old to confirm current availability.
- Use plain copy near branch results, such as “Stock can change. Contact the pharmacy before traveling.”
- Include loading, empty, request error, and retry states. Keep form values when a submission fails. On a report conflict, show the latest saved status and ask for a new submission.
- Use explicit action labels for approval, verification, and suspension. Ask for a reason and show the affected product or branch in confirmation.

## Accessibility

Target WCAG 2.2 AA. Use semantic landmarks, labeled inputs, clear heading order, visible focus, logical keyboard order, and touch targets aimed at 44 by 44 CSS pixels. Announce meaningful result count and mutation status changes without announcing every keystroke. Connect input errors to their fields and restore focus when a dialog closes. Give status and map selection a text equivalent in the list. Honor reduced-motion preferences and preserve readability during loading and error states.

The customer finder combines a labeled medicine combobox, optional location selector and explicit submit action. Public results use all four text-and-icon availability badges. List view is the default. Map markers correspond to the visible result page and preserve access to the list when tiles fail. Confirmation timestamps display Philippine time.

## Customer and portal refresh

Use the Inter type scale, primary #087F73, secondary #123D36, background #F6F9FA, white surfaces, foreground #172B29, success #15803D, warning #B45309 and danger #DC2626. Use higher contrast text on tinted surfaces. Status labels, icons and numbered map pins supplement color. The home illustration is decorative. The mobile quick bar and compact portal menus switch at 960 px. The map list supports pointer resizing, keyboard arrows and a list-only alternative. Preferences store language, text scale and appearance locally. Respect reduced motion and retain visible focus.
