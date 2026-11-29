# UGC BNCC Digital Platoon Portal

Official digital command, cadet archive, recruitment management, and event operations portal for the **Bangladesh National Cadet Corps (BNCC) Platoon** of **Uttara Government College**, established in 2018.

---

## 🚀 Quick Start

### 1. Installation
```bash
npm install
```

### 2. Environment Configuration
Create a local `.env` file based on `.env.example`:
```bash
cp .env.example .env
```

### 3. Development
Start the full-stack dev server (Express backend + Vite HMR on port 3000):
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Build for Production
```bash
npm run build
npm start
```

---

## 📚 Technical Documentation

For detailed technical specifications, architecture diagrams, Role-Based Access Control (RBAC), and Google Drive integration workflows, see:

👉 **[ARCHITECTURE.md](./ARCHITECTURE.md)**

---

## 🛠️ Tech Stack Summary

* **Frontend**: React 19, TypeScript, Tailwind CSS v4, Motion (`motion/react`), React Router DOM v7, Lucide Icons
* **Backend**: Node.js, Express 5, TSX, Multer
* **Database & Auth**: Firebase Firestore (NoSQL), Firebase Authentication
* **Cloud Storage**: Google Drive REST API (OAuth 2.0)
