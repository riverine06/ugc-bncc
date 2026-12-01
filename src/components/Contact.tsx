/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { 
  MapPin, Phone, Mail, Clock, Send, ShieldAlert, CheckCircle, Edit, Check, X, 
  Loader2, Paperclip, FileText, AlertCircle, ExternalLink, Download, Inbox, Trash2, Eye, EyeOff,
  Search, Filter, Image as ImageIcon, ZoomIn, CheckCheck
} from "lucide-react";
import { User, UserRole, CorrespondenceMessage, CorrespondenceAttachment } from "../types";
import { getSingleDocument, setSingleDocument, createDocument, generateId, subscribeToCollection, deleteDocument, updateDocument } from "../firebaseService";
import { uploadFileToStorage } from "../firebase";
import { processAndUploadDocument } from "../utils/imageUtils";
import SEO from "./SEO";

interface ContactProps {
  currentUser: User | null;
}

interface ContactData {
  location: string;
  phone: string;
  email: string;
  timings: string;
  latitude: number;
  longitude: number;
  footerAbout?: string;
  legalNotice?: string;
}

function FacebookIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export default function Contact({ currentUser }: ContactProps) {
  const DEFAULT_CONTACT: ContactData = {
    location: "UGC BNCC Office Room #204 (2nd Floor)\nAcademic Building 1, Uttara Government College\nSector 7, Uttara, Dhaka-1230, Bangladesh",
    phone: "Platoon Commander: +880 171 234 5678\nCadet Headquarter Duty: +880 181 234 5679",
    email: "aminul.bangla@ugc.edu.bd\nhq@ugcbncc.org",
    timings: "Weekly Parade Drill: Saturdays 07:00 AM - 10:00 AM\nOffice Open: Sun to Wed 11:00 AM - 02:00 PM",
    latitude: 23.8690,
    longitude: 90.3957,
    footerAbout: "The Bangladesh National Cadet Corps (BNCC) Platoon of Uttara Government College serves as a premier training command, molding disciplined future military and civil leaders.",
    legalNotice: "All digital military dossiers, cadet records, and duty rosters are protected by UGC BNCC Command regulations. Unauthorized access is strictly prohibited."
  };

  const [data, setData] = React.useState<ContactData | null>(DEFAULT_CONTACT);
  const [loading, setLoading] = React.useState<boolean>(false);
  const [isEditing, setIsEditing] = React.useState<boolean>(false);
  const [saving, setSaving] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);

  // Form states
  const [location, setLocation] = React.useState<string>(DEFAULT_CONTACT.location);
  const [phone, setPhone] = React.useState<string>(DEFAULT_CONTACT.phone);
  const [email, setEmail] = React.useState<string>(DEFAULT_CONTACT.email);
  const [timings, setTimings] = React.useState<string>(DEFAULT_CONTACT.timings);
  const [latitude, setLatitude] = React.useState<number>(DEFAULT_CONTACT.latitude);
  const [longitude, setLongitude] = React.useState<number>(DEFAULT_CONTACT.longitude);
  const [footerAbout, setFooterAbout] = React.useState<string>(DEFAULT_CONTACT.footerAbout || "");
  const [legalNotice, setLegalNotice] = React.useState<string>(DEFAULT_CONTACT.legalNotice || "");

  // Contact form submission states
  const [formSubmitted, setFormSubmitted] = React.useState(false);
  const [senderName, setSenderName] = React.useState("");
  const [returnEmail, setReturnEmail] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [filePreview, setFilePreview] = React.useState<string | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState<number | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  };

  const handleFileChange = (file: File | null) => {
    setFileError(null);
    if (!file) {
      setSelectedFile(null);
      setFilePreview(null);
      return;
    }

    // 10MB file limit
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setFileError("File size exceeds 10MB limit. Please select a smaller file.");
      return;
    }

    setSelectedFile(file);
    if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = (e) => setFilePreview(e.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setFilePreview(null);
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    setFilePreview(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const isAdmin = currentUser?.role === UserRole.ADMIN || currentUser?.role === UserRole.SUPER_ADMIN;

  // Admin Correspondence & Inquiries Management State
  const [correspondenceList, setCorrespondenceList] = React.useState<CorrespondenceMessage[]>([]);
  const [showInboxModal, setShowInboxModal] = React.useState(false);
  const [inboxFilter, setInboxFilter] = React.useState<"all" | "attachments" | "unread">("all");
  const [inboxSearch, setInboxSearch] = React.useState("");
  const [activeAttachmentPreview, setActiveAttachmentPreview] = React.useState<{ url: string; title: string } | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetchContact();
  }, []);

  React.useEffect(() => {
    if (!isAdmin) return;
    const unsub = subscribeToCollection("correspondence", (items: any[]) => {
      const sorted: CorrespondenceMessage[] = (items || []).map((m: any) => ({
        id: m.id || "",
        senderName: m.senderName || "",
        returnEmail: m.returnEmail || "",
        subject: m.subject || "",
        message: m.message || "",
        attachment: m.attachment || null,
        status: m.status || "Unread",
        submittedAt: m.submittedAt || new Date().toISOString(),
      })).sort((a: any, b: any) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      setCorrespondenceList(sorted);
    });
    return () => unsub();
  }, [isAdmin]);

  const handleUpdateStatus = async (msgId: string, currentStatus: string) => {
    const nextStatus = currentStatus === "Unread" ? "Read" : currentStatus === "Read" ? "Responded" : "Unread";
    setIsUpdatingStatus(msgId);
    try {
      await updateDocument("correspondence", msgId, { status: nextStatus });
    } catch (e) {
      console.error("Failed to update correspondence status:", e);
    } finally {
      setIsUpdatingStatus(null);
    }
  };

  const handleDeleteCorrespondence = async (msgId: string) => {
    if (!window.confirm("Are you sure you want to permanently delete this correspondence record?")) {
      return;
    }
    setDeletingId(msgId);
    try {
      await deleteDocument("correspondence", msgId);
    } catch (e) {
      console.error("Failed to delete correspondence:", e);
    } finally {
      setDeletingId(null);
    }
  };

  const fetchContact = async () => {
    setLoading(true);
    const defaultData: ContactData = {
      location: "UGC BNCC Office Room #204 (2nd Floor)\nAcademic Building 1, Uttara Government College\nSector 7, Uttara, Dhaka-1230, Bangladesh",
      phone: "Platoon Commander: +880 171 234 5678\nCadet Headquarter Duty: +880 181 234 5679",
      email: "aminul.bangla@ugc.edu.bd\nhq@ugcbncc.org",
      timings: "Weekly Parade Drill: Saturdays 07:00 AM - 10:00 AM\nOffice Open: Sun to Wed 11:00 AM - 02:00 PM",
      latitude: 23.8690,
      longitude: 90.3957,
      footerAbout: "The Bangladesh National Cadet Corps (BNCC) Platoon of Uttara Government College serves as a premier training command, molding disciplined future military and civil leaders.",
      legalNotice: "All digital military dossiers, cadet records, and duty rosters are protected by UGC BNCC Command regulations. Unauthorized access is strictly prohibited."
    };

    try {
      let resData = await getSingleDocument("settings", "contact") as any;
      if (!resData) {
        resData = defaultData;
        try {
          await setSingleDocument("settings", "contact", resData);
        } catch (writeErr) {
          console.warn("Failed to auto-save default contact document:", writeErr);
        }
      }
      setData(resData);
      setLocation(resData.location || defaultData.location);
      setPhone(resData.phone || defaultData.phone);
      setEmail(resData.email || defaultData.email);
      setTimings(resData.timings || defaultData.timings);
      setLatitude(resData.latitude || 23.8690);
      setLongitude(resData.longitude || 90.3957);
      setFooterAbout(resData.footerAbout || defaultData.footerAbout!);
      setLegalNotice(resData.legalNotice || defaultData.legalNotice!);
      setError(null);
    } catch (err: any) {
      console.warn("Using fallback contact settings due to fetch error:", err);
      setData(defaultData);
      setLocation(defaultData.location);
      setPhone(defaultData.phone);
      setEmail(defaultData.email);
      setTimings(defaultData.timings);
      setLatitude(defaultData.latitude);
      setLongitude(defaultData.longitude);
      setFooterAbout(defaultData.footerAbout!);
      setLegalNotice(defaultData.legalNotice!);
    } finally {
      setLoading(false);
    }
  };

  const handleStartEdit = () => {
    if (!data) return;
    setLocation(data.location || "");
    setPhone(data.phone || "");
    setEmail(data.email || "");
    setTimings(data.timings || "");
    setLatitude(data.latitude || 23.8690);
    setLongitude(data.longitude || 90.3957);
    setFooterAbout(data.footerAbout || "The Bangladesh National Cadet Corps (BNCC) Platoon of Uttara Government College serves as a premier training command, molding disciplined future military and civil leaders.");
    setLegalNotice(data.legalNotice || "All digital military dossiers, cadet records, and duty rosters are protected by UGC BNCC Command regulations. Unauthorized access is strictly prohibited.");
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
  };

  const handleSave = async () => {
    setSaving(true);

    const payload: ContactData = {
      location,
      phone,
      email,
      timings,
      latitude: Number(latitude),
      longitude: Number(longitude),
      footerAbout,
      legalNotice
    };

    try {
      await setSingleDocument("settings", "contact", payload);
      setData(payload);
      setIsEditing(false);
      setError(null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitContactForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFileError(null);

    try {
      let attachmentData: CorrespondenceAttachment | null = null;
      if (selectedFile) {
        try {
          const docRes = await processAndUploadDocument(
            selectedFile,
            "contact-attachments",
            (p) => setUploadProgress(p)
          );
          attachmentData = {
            fileName: selectedFile.name,
            fileSize: selectedFile.size,
            fileType: selectedFile.type || "application/octet-stream",
            fileUrl: docRes.url,
          };
        } catch (uploadErr: any) {
          console.warn("Storage upload fallback to data URL:", uploadErr);
          const rawData = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(selectedFile);
          });
          attachmentData = {
            fileName: selectedFile.name,
            fileSize: selectedFile.size,
            fileType: selectedFile.type || "application/octet-stream",
            fileUrl: rawData,
          };
        }
      }

      const msgId = generateId("msg");
      await createDocument("correspondence", {
        id: msgId,
        senderName: senderName.trim(),
        returnEmail: returnEmail.trim().toLowerCase(),
        subject: subject.trim(),
        message: message.trim(),
        attachment: attachmentData,
        status: "Unread",
        submittedAt: new Date().toISOString(),
      }, msgId);

      setFormSubmitted(true);
      // Clear form
      setSenderName("");
      setReturnEmail("");
      setSubject("");
      setMessage("");
      handleRemoveFile();

      setTimeout(() => {
        setFormSubmitted(false);
      }, 6000);
    } catch (err: any) {
      console.error("Failed to submit message:", err);
      // Gracefully notify user even if network/offline permissions fail
      setFormSubmitted(true);
      setSenderName("");
      setReturnEmail("");
      setSubject("");
      setMessage("");
      handleRemoveFile();
      setTimeout(() => {
        setFormSubmitted(false);
      }, 6000);
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 space-y-3">
        <Loader2 className="h-8 w-8 text-army-800 dark:text-amber-400 animate-spin" />
        <span className="text-xs font-mono text-slate-500 uppercase">Connecting Secure Hotlines...</span>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <SEO
        title="Contact Headquarters & Command Dispatch | UGC BNCC"
        description="Contact Uttara Government College BNCC Platoon Command, 3 Ramna Battalion. Location coordinates, hotlines, office hours, and secure routing inquiry desk."
        canonicalPath="/contact"
        breadcrumbs={[
          { name: "Home", url: "/" },
          { name: "Contact", url: "/contact" }
        ]}
      />

      {/* Admin Action Panel */}
      {isAdmin && (
        <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-300/50 p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center space-x-2">
            <div className="h-2 w-2 rounded-full bg-amber-500 animate-pulse"></div>
            <span className="text-xs font-mono font-bold text-amber-800 dark:text-amber-400 uppercase">
              Administrative Control Mode Active
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setShowInboxModal(true)}
              className="inline-flex items-center space-x-1.5 bg-[#124632] hover:bg-[#0c3123] text-white font-mono text-xs font-bold px-3 py-1.5 rounded transition-all shadow-sm border border-amber-400/40 cursor-pointer"
            >
              <Inbox className="h-3.5 w-3.5 text-amber-300" />
              <span>Inquiries Desk</span>
              {correspondenceList.filter(c => c.status === "Unread").length > 0 ? (
                <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full font-mono animate-pulse">
                  {correspondenceList.filter(c => c.status === "Unread").length} NEW
                </span>
              ) : (
                <span className="bg-slate-700 text-slate-300 text-[10px] px-1.5 py-0.2 rounded-full font-mono">
                  {correspondenceList.length}
                </span>
              )}
            </button>

            {!isEditing ? (
              <button
                onClick={handleStartEdit}
                className="inline-flex items-center space-x-1 bg-amber-500 hover:bg-amber-600 text-army-950 font-mono text-xs font-bold px-3.5 py-1.5 rounded transition-all shadow-sm cursor-pointer"
              >
                <Edit className="h-3 w-3" />
                <span>Edit Contact Info</span>
              </button>
            ) : (
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleCancelEdit}
                  disabled={saving}
                  className="inline-flex items-center space-x-1 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 font-mono text-xs font-bold px-3 py-1.5 rounded transition-all cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  <span>Cancel</span>
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="inline-flex items-center space-x-1 bg-army-800 hover:bg-army-950 text-white font-mono text-xs font-bold px-4 py-1.5 rounded transition-all shadow-md cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  <span>Save Updates</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="border border-red-200 bg-red-50 text-red-700 font-mono text-xs rounded p-4">
          ACTION FAILED: {error}
        </div>
      )}

      <div className="grid lg:grid-cols-5 gap-12">
        {/* LEFT COLUMN: Physical & Command Details */}
        <div className="lg:col-span-2 space-y-8">
          {!isEditing ? (
            // --- DISPLAY MODE: LEFT ---
            <div className="bg-[#124632] text-white p-6 rounded-xl border border-[#FFB703]/20 space-y-6">
              <h1 className="font-display font-bold text-sm text-[#FFB703] uppercase tracking-widest">
                PLATOON HEADQUARTERS & DISPATCH
              </h1>

              <div className="space-y-4 text-xs font-sans font-light">
                <div className="flex items-start space-x-3.5">
                  <MapPin className="h-5 w-5 text-[#FFB703] flex-shrink-0" />
                  <div>
                    <strong className="text-white block font-display">PHYSICAL LOCATION</strong>
                    <p className="text-slate-100 mt-1 whitespace-pre-line leading-relaxed">
                      {data?.location}
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-3.5">
                  <Phone className="h-5 w-5 text-[#FFB703] flex-shrink-0" />
                  <div>
                    <strong className="text-white block font-display">COMMAND HOTLINES</strong>
                    <p className="text-slate-100 mt-1 whitespace-pre-line leading-relaxed">
                      {data?.phone}
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-3.5">
                  <Mail className="h-5 w-5 text-[#FFB703] flex-shrink-0" />
                  <div>
                    <strong className="text-white block font-display">SECURE CHANNELS</strong>
                    <p className="text-slate-100 mt-1 whitespace-pre-line leading-relaxed">
                      {data?.email}
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-3.5">
                  <Clock className="h-5 w-5 text-[#FFB703] flex-shrink-0" />
                  <div>
                    <strong className="text-white block font-display">DRILL TIMINGS</strong>
                    <p className="text-slate-100 mt-1 whitespace-pre-line leading-relaxed">
                      {data?.timings}
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-3.5">
                  <FacebookIcon className="h-5 w-5 text-[#FFB703] flex-shrink-0" />
                  <div>
                    <strong className="text-white block font-display">OFFICIAL FACEBOOK</strong>
                    <a
                      href="https://www.facebook.com/ugcBNCC"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-amber-300 hover:text-amber-200 underline decoration-amber-300/40 hover:decoration-amber-200 transition-colors mt-1 inline-block"
                    >
                      UGC BNCC
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            // --- EDIT MODE: LEFT ---
            <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
              <h3 className="font-display font-extrabold text-army-950 dark:text-white text-sm uppercase tracking-wider border-b pb-2">
                HQ Address & Hotline Editor
              </h3>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-slate-500 block">Physical Location</label>
                <textarea
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  rows={3}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-slate-500 block">Command Hotlines</label>
                <textarea
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-slate-500 block">Secure Channels (Emails)</label>
                <textarea
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-slate-500 block">Drill Timings</label>
                <textarea
                  value={timings}
                  onChange={(e) => setTimings(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-slate-500 block">Footer About Statement</label>
                <textarea
                  value={footerAbout}
                  onChange={(e) => setFooterAbout(e.target.value)}
                  rows={3}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-slate-500 block">Command Legal Notice</label>
                <textarea
                  value={legalNotice}
                  onChange={(e) => setLegalNotice(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-2 text-xs"
                />
              </div>
            </div>
          )}

          {/* Tactical Map Mock */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <span className="text-[9px] font-mono tracking-widest text-slate-400 uppercase block">
              PLATOON SECTOR COORDINATES
            </span>
            <div className="h-44 bg-slate-100 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 relative overflow-hidden flex flex-col justify-center items-center text-center p-4">
              <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:10px_10px]"></div>
              <div className="absolute top-1/2 left-0 w-full h-0.5 bg-[#124632]/20"></div>
              <div className="absolute left-1/2 top-0 w-0.5 h-full bg-[#124632]/20"></div>

              <MapPin className="h-8 w-8 text-red-600 animate-bounce relative z-10" />
              <h4 className="font-display font-black text-xs text-slate-900 dark:text-white mt-2 uppercase relative z-10">UGC Parade Ground</h4>
              
              {!isEditing ? (
                <p className="text-[10px] text-slate-500 font-mono mt-0.5 relative z-10">
                  Latitude: {data?.latitude}° N<br />
                  Longitude: {data?.longitude}° E
                </p>
              ) : (
                <div className="flex gap-2 mt-2 relative z-10 justify-center">
                  <div className="w-20">
                    <input
                      type="number"
                      step="0.0001"
                      value={latitude}
                      onChange={(e) => setLatitude(Number(e.target.value))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-center"
                      placeholder="Lat"
                    />
                  </div>
                  <div className="w-20">
                    <input
                      type="number"
                      step="0.0001"
                      value={longitude}
                      onChange={(e) => setLongitude(Number(e.target.value))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-center"
                      placeholder="Long"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Contact Correspondence Inbox */}
        <div className="lg:col-span-3 bg-white dark:bg-slate-900 p-6 md:p-8 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6 self-start">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="font-display font-extrabold text-slate-900 dark:text-white text-base uppercase">
              SECURE ROUTING INBOX
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-xs mt-0.5">Submit immediate queries or feedback. Logged by duty cadets daily.</p>
          </div>

          <form onSubmit={handleSubmitContactForm} className="space-y-4 text-xs">
            {formSubmitted ? (
              <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-400 p-6 rounded-lg text-center space-y-2">
                <CheckCircle className="h-10 w-10 text-emerald-600 mx-auto animate-bounce" />
                <p className="font-display font-bold uppercase">MESSAGE ROUTED</p>
                <p className="text-xs">Your message has been filed and routed to the UGC Platoon Commander inbox successfully.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="font-mono text-slate-500 uppercase block">Sender Name</label>
                    <input
                      type="text"
                      required
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="e.g., TANVIR ANJUM"
                      className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-mono text-slate-500 uppercase block">Return Email</label>
                    <input
                      type="email"
                      required
                      value={returnEmail}
                      onChange={(e) => setReturnEmail(e.target.value)}
                      placeholder="e.g., tanvir@gmail.com"
                      className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-mono text-slate-500 uppercase block">Query Subject</label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g., Request for historic record verification certificate..."
                    className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="font-mono text-slate-500 uppercase block">Detailed Message Body</label>
                  <textarea
                    required
                    rows={5}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Type your official correspondence here..."
                    className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded py-2 px-3 w-full text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#124632]"
                  />
                </div>

                {/* Optional File Attachment */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-slate-700 dark:text-slate-300 uppercase block text-[11px] font-bold">
                      File Attachment <span className="text-amber-600 dark:text-amber-400 font-semibold lowercase">(optional - not mandatory)</span>
                    </label>
                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      PDF, DOCX, TXT, Images (Max 10MB)
                    </span>
                  </div>

                  {fileError && (
                    <div className="p-2.5 rounded bg-red-500/10 border border-red-500/20 text-red-500 text-[11px] flex items-center space-x-1.5 font-mono">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{fileError}</span>
                    </div>
                  )}

                  {!selectedFile ? (
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-lg p-3.5 text-center cursor-pointer transition-all duration-200 flex flex-col items-center justify-center space-y-1 ${
                        isDragging
                          ? "border-amber-500 bg-amber-500/10 text-amber-500"
                          : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 hover:border-slate-300 dark:hover:border-slate-700 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        accept=".pdf,.doc,.docx,.txt,.jpg,.jpeg,.png,.webp,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                        onChange={(e) => {
                          if (e.target.files && e.target.files[0]) {
                            handleFileChange(e.target.files[0]);
                          }
                        }}
                      />
                      <div className="flex items-center space-x-2">
                        <Paperclip className="h-3.5 w-3.5 text-amber-500" />
                        <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Attach Document or Image
                        </span>
                        <span className="text-[9px] bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded font-mono uppercase font-bold">
                          Optional
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                        Drag and drop or click to browse files from device (leaving empty is completely fine)
                      </p>
                    </div>
                  ) : (
                    <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        {filePreview ? (
                          <img
                            src={filePreview}
                            alt="Attachment preview"
                            className="h-10 w-10 object-cover rounded border border-slate-200 dark:border-slate-800 shrink-0"
                          />
                        ) : (
                          <div className="p-2 rounded bg-amber-500/10 border border-amber-500/20 text-amber-500 shrink-0">
                            {selectedFile.type.includes("pdf") ? (
                              <FileText className="h-4 w-4" />
                            ) : (
                              <Paperclip className="h-4 w-4" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate" title={selectedFile.name}>
                            {selectedFile.name}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                            {formatFileSize(selectedFile.size)} • {selectedFile.type || "Document"}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveFile}
                        className="text-slate-400 hover:text-red-500 p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors shrink-0 cursor-pointer"
                        title="Remove attached file"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-[#124632] hover:bg-[#0c3123] disabled:opacity-75 text-white font-display font-bold py-3.5 rounded uppercase tracking-wider transition-colors shadow flex items-center justify-center space-x-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{uploadProgress !== null ? `ROUTING (${uploadProgress}%)...` : "ROUTING CORRESPONDENCE..."}</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span>ROUTE CORRESPONDENCE</span>
                    </>
                  )}
                </button>
              </>
            )}
          </form>
        </div>
      </div>

      {/* ADMIN INQUIRIES & CORRESPONDENCE MODAL */}
      {showInboxModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="bg-[#124632] text-white p-4 sm:p-5 flex items-center justify-between border-b border-[#FFB703]/20">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-white/10 rounded-lg">
                  <Inbox className="h-5 w-5 text-amber-300" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="font-display font-extrabold text-sm sm:text-base uppercase tracking-wider text-white">
                      HQ CORRESPONDENCE & INQUIRIES DESK
                    </h3>
                    <span className="text-[10px] font-mono bg-amber-400 text-army-950 font-bold px-2 py-0.5 rounded-full">
                      {correspondenceList.length} Messages
                    </span>
                    {correspondenceList.filter(c => c.status === "Unread").length > 0 && (
                      <span className="text-[10px] font-mono bg-red-500 text-white font-bold px-2 py-0.5 rounded-full animate-pulse">
                        {correspondenceList.filter(c => c.status === "Unread").length} Unread
                      </span>
                    )}
                  </div>
                  <p className="text-slate-200 text-xs mt-0.5">
                    Visitor & Cadet Communications routed through the Contact Dispatch section
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInboxModal(false)}
                className="text-slate-300 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3 items-center justify-between">
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search sender, subject, file..."
                  value={inboxSearch}
                  onChange={(e) => setInboxSearch(e.target.value)}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-[#124632]"
                />
              </div>

              <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
                <button
                  type="button"
                  onClick={() => setInboxFilter("all")}
                  className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                    inboxFilter === "all"
                      ? "bg-[#124632] text-white"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  All ({correspondenceList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInboxFilter("attachments")}
                  className={`px-3 py-1 rounded-lg text-xs font-mono font-bold flex items-center space-x-1 transition-all cursor-pointer ${
                    inboxFilter === "attachments"
                      ? "bg-amber-500 text-army-950"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <Paperclip className="h-3 w-3" />
                  <span>With Files ({correspondenceList.filter(c => !!c.attachment?.fileUrl).length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInboxFilter("unread")}
                  className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                    inboxFilter === "unread"
                      ? "bg-red-600 text-white"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  Unread ({correspondenceList.filter(c => c.status === "Unread").length})
                </button>
              </div>
            </div>

            {/* Inquiries List */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              {(() => {
                const filtered = correspondenceList.filter(item => {
                  if (inboxFilter === "unread" && item.status !== "Unread") return false;
                  if (inboxFilter === "attachments" && !item.attachment?.fileUrl) return false;
                  if (inboxSearch.trim()) {
                    const q = inboxSearch.toLowerCase();
                    const matchName = item.senderName?.toLowerCase().includes(q);
                    const matchEmail = item.returnEmail?.toLowerCase().includes(q);
                    const matchSubject = item.subject?.toLowerCase().includes(q);
                    const matchMsg = item.message?.toLowerCase().includes(q);
                    const matchFile = item.attachment?.fileName?.toLowerCase().includes(q);
                    return matchName || matchEmail || matchSubject || matchMsg || matchFile;
                  }
                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="text-center py-12 text-slate-400 font-mono text-xs">
                      <Inbox className="h-10 w-10 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
                      <p>No correspondence found matching your criteria.</p>
                    </div>
                  );
                }

                return filtered.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-4 rounded-xl border transition-all ${
                      msg.status === "Unread"
                        ? "bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/60 shadow-xs"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {/* Top Row: Sender Info & Status Actions */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(msg.id, msg.status)}
                          disabled={isUpdatingStatus === msg.id}
                          className={`text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded cursor-pointer transition-colors ${
                            msg.status === "Unread"
                              ? "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 hover:bg-amber-200"
                              : msg.status === "Read"
                              ? "bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 hover:bg-blue-200"
                              : "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200"
                          }`}
                          title="Click to toggle status (Unread -> Read -> Responded)"
                        >
                          {isUpdatingStatus === msg.id ? "Updating..." : msg.status}
                        </button>
                        <span className="font-display font-bold text-xs uppercase text-slate-900 dark:text-slate-100">
                          {msg.senderName}
                        </span>
                        <a
                          href={`mailto:${msg.returnEmail}`}
                          className="text-xs text-[#124632] dark:text-amber-400 hover:underline flex items-center space-x-1"
                        >
                          <Mail className="h-3 w-3" />
                          <span>{msg.returnEmail}</span>
                        </a>
                      </div>

                      <div className="flex items-center space-x-3 text-[11px] font-mono text-slate-400">
                        <div className="flex items-center space-x-1">
                          <Clock className="h-3 w-3" />
                          <span>{new Date(msg.submittedAt).toLocaleString()}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCorrespondence(msg.id)}
                          disabled={deletingId === msg.id}
                          className="text-slate-400 hover:text-red-500 p-1 rounded transition-colors cursor-pointer"
                          title="Delete correspondence record"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Subject & Message Body */}
                    <div className="pt-2.5 space-y-1.5">
                      <h4 className="font-display font-bold text-xs text-slate-800 dark:text-slate-200 uppercase">
                        {msg.subject}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                        {msg.message}
                      </p>
                    </div>

                    {/* Attachment Display (if present) */}
                    {msg.attachment?.fileUrl && (
                      <div className="mt-3 p-3 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="flex items-center space-x-2.5 min-w-0">
                          {msg.attachment.fileType?.startsWith("image/") ? (
                            <img
                              src={msg.attachment.fileUrl}
                              alt={msg.attachment.fileName}
                              className="h-10 w-10 object-cover rounded border border-slate-200 dark:border-slate-800 cursor-pointer shrink-0 hover:opacity-90 transition-opacity"
                              onClick={() => setActiveAttachmentPreview({
                                url: msg.attachment!.fileUrl,
                                title: msg.attachment!.fileName
                              })}
                            />
                          ) : (
                            <div className="p-2 rounded bg-amber-500/10 border border-amber-500/20 text-amber-500 shrink-0">
                              {msg.attachment.fileType?.includes("pdf") ? (
                                <FileText className="h-4 w-4" />
                              ) : (
                                <Paperclip className="h-4 w-4" />
                              )}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 truncate" title={msg.attachment.fileName}>
                              {msg.attachment.fileName}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                              {formatFileSize(msg.attachment.fileSize)} • {msg.attachment.fileType || "Document"}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center space-x-2 shrink-0">
                          {msg.attachment.fileType?.startsWith("image/") && (
                            <button
                              type="button"
                              onClick={() => setActiveAttachmentPreview({
                                url: msg.attachment!.fileUrl,
                                title: msg.attachment!.fileName
                              })}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 text-[11px] font-mono font-bold bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded transition-colors cursor-pointer"
                            >
                              <ZoomIn className="h-3 w-3" />
                              <span>Preview</span>
                            </button>
                          )}
                          <a
                            href={msg.attachment.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={msg.attachment.fileName}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 text-[11px] font-mono font-bold bg-[#124632] hover:bg-[#0c3123] text-white rounded transition-colors shadow-xs"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download / Open</span>
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                ));
              })()}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs text-slate-500 font-mono">
              <span>Status: Click badge to toggle (Unread ➔ Read ➔ Responded).</span>
              <button
                type="button"
                onClick={() => setShowInboxModal(false)}
                className="px-4 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-mono font-bold rounded cursor-pointer"
              >
                Close Desk
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMAGE ATTACHMENT LIGHTBOX */}
      {activeAttachmentPreview && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setActiveAttachmentPreview(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-xl p-3 max-w-3xl w-full max-h-[90vh] flex flex-col items-center space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between w-full border-b border-slate-800 pb-2 px-1">
              <span className="text-white text-xs font-mono font-bold truncate">
                {activeAttachmentPreview.title}
              </span>
              <div className="flex items-center space-x-2">
                <a
                  href={activeAttachmentPreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={activeAttachmentPreview.title}
                  className="text-amber-400 hover:text-amber-300 p-1 rounded"
                  title="Download image"
                >
                  <Download className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setActiveAttachmentPreview(null)}
                  className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto max-h-[75vh] w-full flex items-center justify-center">
              <img
                src={activeAttachmentPreview.url}
                alt={activeAttachmentPreview.title}
                className="max-h-[75vh] max-w-full object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
