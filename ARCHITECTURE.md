# UGC BNCC Digital Platoon Portal — System Architecture & Technical Documentation

This document provides a comprehensive technical breakdown of the architecture, design patterns, data flows, security controls, and module structure of the **UGC BNCC Digital Platoon Portal** for the Bangladesh National Cadet Corps (BNCC) Platoon of Uttara Government College.

---

## 1. High-Level Architecture Overview

The system is designed as a secure, reactive, full-stack single-page application (SPA) supported by an Express backend server and backed by Google Cloud / Firebase services.

```
                              ┌───────────────────────────────────────────────┐
                              │                 CLIENT BROWSER                │
                              │  React 19 + TypeScript + Tailwind CSS v4      │
                              │                                               │
                              │   Public Portal           Admin Command Panel │
                              │   - Cadet Directory       - Personnel (RBAC)  │
                              │   - Alumni Spotlight      - Operations/Events │
                              │   - Historical Gallery    - Notice Board CMS  │
                              │   - Admissions / RSVP     - Audit Logs & Mods │
                              └──────────────┬────────────────────────┬───────┘
                                             │                        │
                       Real-time Subscriptions/Docs           REST API / Uploads
                                             │                        │
                                             ▼                        ▼
               ┌─────────────────────────────────────────┐  ┌─────────────────────────┐
               │         FIREBASE CLOUD PLATFORM         │  │    EXPRESS 5 SERVER     │
               │                                         │  │  (Node.js + TSX Engine) │
               │  ┌─────────────────┐ ┌───────────────┐  │  │                         │
               │  │  Firebase Auth  │ │   Firestore   │  │  │  - /api/drive/upload    │
               │  │  (RBAC Tokens)  │ │  (NoSQL DB)   │  │  │  - /api/drive/sync      │
               │  └─────────────────┘ └───────────────┘  │  │  - /api/drive/verify    │
               │           ▲                 ▲           │  │  - Static / Dev Proxy   │
               └───────────┼─────────────────┼───────────┘  └────────────┬────────────┘
                           │                 │                           │
                           │   RBAC Rules    │                           │ OAuth 2.0
                           │ (Security Gate) │                           │ Bearer Tokens
                           ▼                 ▼                           ▼
               ┌─────────────────────────────────────────┐  ┌─────────────────────────┐
               │         FIRESTORE SECURITY RULES        │  │    GOOGLE DRIVE API     │
               │  Super Admin: faisal.ab4303@gmail.com   │  │  (Platoon File Archive) │
               │  Admin Clearance / Moderator Scope      │  │  Hierarchy: Public &    │
               │  Public Read (Published content only)   │  │  Private Folders        │
               └─────────────────────────────────────────┘  └─────────────────────────┘
```

---

## 2. Technology Stack & Key Dependencies

| Domain | Technology / Library | Version | Role in Application |
|---|---|---|---|
| **Language** | TypeScript | ~5.8 | Type safety across client components, data interfaces, and server routes |
| **Frontend Framework** | React | ^19.0.1 | Component-driven UI, modern hooks, Error Boundaries, Suspense |
| **Build & Tooling** | Vite | ^6.2.3 | Bundler and dev server with instant HMR and asset pipeline |
| **Styling** | Tailwind CSS | ^4.1.14 | Utility-first CSS, dark/light mode, custom tactical military color palette |
| **Routing** | React Router DOM | ^7.18.1 | Declarative SPA navigation and dynamic view states |
| **Animations** | Motion (`motion/react`) | ^12.23.24 | Smooth view transitions, dynamic counters, and modal animations |
| **Icons** | Lucide React | ^0.546.0 | Semantic tactical, navigational, and administrative icons |
| **Backend Server** | Express | ^5.3.0 | REST API gateway, file upload handling, and dev server proxy |
| **Execution Engine**| TSX | ^4.23.15 | Zero-build real-time TypeScript execution for the server |
| **File Handling** | Multer | ^2.4.0 | In-memory stream processing for media uploads up to 25MB |
| **Database & Auth** | Firebase SDK | ^12.16.0 | Firestore real-time NoSQL database and Firebase Authentication |
| **Cloud Storage** | Google Drive REST API | v3 | Structured cloud storage archive for platoon media and records |

---

## 3. Directory & File Structure

```
├── .env.example                     # Environment template (NO SECRETS COMMITTED)
├── ARCHITECTURE.md                  # System architecture documentation (this file)
├── firebase-blueprint.json          # Firestore schema definition and RBAC roles
├── firestore.rules                  # Production security rules enforcing RBAC
├── index.html                       # HTML5 entry point with SEO metadata
├── package.json                     # Project scripts and dependency declarations
├── server.ts                        # Express 5 backend server & Drive API proxy
├── storage.rules                    # Firebase storage fallback security rules
├── tsconfig.json                    # TypeScript compiler configuration
├── vite.config.ts                   # Vite build and plugin configurations
├── public/                          # Static public assets (badges, logos, fallback images)
└── src/
    ├── main.tsx                     # React root bootstrap & error boundary mount
    ├── App.tsx                      # Primary application layout, routing & auth context
    ├── types.ts                     # TypeScript data interfaces, enums & role definitions
    ├── index.css                    # Tailwind CSS v4 theme variables and base styles
    ├── firebase.ts                  # Firebase app initialization (Auth & Firestore)
    ├── firebaseService.ts           # Firestore CRUD operations, listeners & helpers
    ├── components/                  # Public and shared UI components
    │   ├── Home.tsx                 # Dynamic landing page (Hero, Ledger, Alumni Spotlight, CMS)
    │   ├── CadetDirectory.tsx       # Searchable personnel roster with filters
    │   ├── CadetProfile.tsx         # Detailed dossier view with service achievements
    │   ├── Leadership.tsx           # Command hierarchy & PUO history
    │   ├── EventPortal.tsx          # Platoon drills, operational calendar & RSVP
    │   ├── Gallery.tsx              # Historical photograph archive
    │   ├── DocumentLibrary.tsx      # Manuals, drill SOPs, and circulars
    │   ├── Recruitment.tsx          # Prospective cadet admission forms
    │   ├── Contact.tsx              # Secure communication inbox & contact form
    │   ├── Header.tsx               # Top command bar with user role badges & theme toggle
    │   ├── LoginModal.tsx           # Authentication modal (Cadet, Moderator, Admin)
    │   ├── SEO.tsx                  # Meta tags & JSON-LD structured data engine
    │   ├── AdminDashboard.tsx       # Main administrative command control center
    │   └── admin/                   # Modular administrative sub-panels
    │       ├── DashboardOverview.tsx    # Live statistics, recent activity & system status
    │       ├── MembersManager.tsx       # Cadet roster management, promotions & status
    │       ├── AdmissionsInbox.tsx      # Application review and acceptance flow
    │       ├── OperationsScheduler.tsx  # Drills, camps, and parade scheduler
    │       ├── NoticeBoardCMS.tsx       # Real-time circulars and announcements
    │       ├── GalleryCMS.tsx           # Media upload and gallery photo management
    │       ├── DocumentVaultCMS.tsx     # Platoon SOPs and document uploads
    │       ├── LeadershipReferences.tsx # Commanding Officer and PUO directory
    │       ├── AuditLogsTrail.tsx       # System audit log trail & moderator creation
    │       ├── DatabaseIntegrityCMS.tsx # Firestore collections health & integrity
    │       ├── CmsSettingsPanel.tsx     # Homepage dynamic content and motto controls
    │       ├── RecycleBinCMS.tsx        # Soft-deleted records recovery panel
    │       └── SecureInbox.tsx          # Public contact queries & feedback
    ├── services/                    # Domain-specific backend & database operations
    │   ├── auth.ts                  # Authentication state, login, and role detection
    │   ├── cadets.ts                # Personnel records and query services
    │   ├── events.ts                # Event scheduling, RSVPs, and operational notices
    │   ├── storageService.ts        # Cloud media upload proxy to Google Drive
    │   └── activityLogs.ts          # Operational audit trail logger
    └── utils/                       # Shared utility functions
        ├── biographyGenerator.ts    # Automated military biography builder
        ├── seoSchemas.ts            # Schema.org JSON-LD generators
        └── useDebounce.ts           # Tactical search input debounce hook
```

---

## 4. Security & Role-Based Access Control (RBAC)

The application enforces strict **Role-Based Access Control (RBAC)** across the UI, the Express backend, and the Firestore security rules.

### Roles & Clearance Levels

| Role | Identification | Permissions |
|---|---|---|
| **Super Admin** | `faisal.ab4303@gmail.com` | Full system governance, appointing/revoking moderators, Google Drive OAuth connection, system configuration, permanent purging |
| **Admin** | Role claim `admin` or designated officer | Member profile approval, event scheduling, notice publication, document vault management, admissions processing |
| **Moderator** | Appointed by Admin via Cadet ID/Name | Front-line content review, admissions screening, notice drafting, gallery submissions; restricted from super-admin operations |
| **Cadet / Member** | Authenticated cadet account | View own profile dossier, update contact info, download internal manuals, RSVP to drills |
| **Public Guest** | Unauthenticated visitor | Read-only access to published announcements, public gallery, active cadet roster, and submit recruit applications |

### Firestore Security Rule Principles (`firestore.rules`)
- **Principle of Least Privilege**: Public users can only read non-sensitive, approved records (`isPublic == true`, `isDeleted != true`).
- **Audit Logging Immutability**: Audit log entries (`audit_logs` collection) can be created by authenticated staff, but cannot be modified or overwritten.
- **Drive Isolation**: Google Drive storage synchronization tokens are accessible only to the sole designated Super Admin email.

---

## 5. Google Drive Cloud Storage Integration

Media (cadet portraits, event banners, historical gallery photos, and internal circulars) is synchronized to a structured Google Drive folder repository.

### Drive Directory Hierarchy
```
UGC BNCC/
├── Public/
│   ├── Profiles/
│   │   ├── Active Cadets/
│   │   ├── Alumni/
│   │   └── PUO/
│   ├── Camps/
│   ├── Events/
│   ├── Gallery/
│   └── Achievements/
├── Documents/
└── Private/
    ├── Cadet Records/
    ├── Attachments/
    └── Internal Documents/
```

### Upload & Sync Flow
1. **Selection**: User uploads an image via `ImageField.tsx` or `AdminDashboard.tsx`.
2. **Transfer**: Client sends a `multipart/form-data` request with the file buffer to `/api/drive/upload`.
3. **Authorization**: The Express server verifies the caller's OAuth 2.0 token against Google Drive API.
4. **Placement**: Server creates or retrieves the appropriate subfolder using `folderCache` and uploads the file with public read permissions (for public categories).
5. **Persistence**: The returned direct web-view URL is saved to the Firestore document record.

---

## 6. Audit Trail & Moderator Credentials Workflow

When an Admin appoints a new Moderator:
1. **Referral by Cadet ID or Name**: Admin inputs the cadet's ID or name in `AuditLogsTrail.tsx`.
2. **Auto-Capture**: The system searches Firestore and captures their verified email address.
3. **Credential Establishment**: Admin assigns an initial secure access password.
4. **Copy & Dispatch**: An instant copy button is provided for easy credential dispatch to the moderator.
5. **Auditing**: An immutable event is written to `audit_logs` recording the appointment time, admin email, and cadet ID.

---

## 7. Running the Application Locally

### Prerequisites
- **Node.js**: v18.0.0 or higher
- **npm** or **bun** package manager

### Installation Steps
```bash
# 1. Clone the repository
git clone <your-repository-url>
cd ugc-bncc-digital-platoon

# 2. Install dependencies
npm install

# 3. Configure environment variables (copy template)
cp .env.example .env

# 4. Start the development server (runs Express on port 3000 with Vite middleware)
npm run dev
```

The application will be accessible at `http://localhost:3000`.

### Building for Production
```bash
# Build the client bundle
npm run build

# Start the full-stack production server
npm start
```

---

## 8. Git Commit & Push Guidelines

When pushing updates to your Git repository:

1. **Check Working Tree**:
   ```bash
   git status
   ```
2. **Stage Intended Files**:
   ```bash
   git add ARCHITECTURE.md src/ server.ts package.json
   ```
3. **Commit with Conventional Messages**:
   ```bash
   git commit -m "docs: add comprehensive system architecture documentation"
   ```
4. **Push to Remote**:
   ```bash
   git push origin main
   ```

> **Security Reminder**: Never stage `.env` or files containing secret API keys or credentials. All production secrets must be managed via server-side environment variables.
