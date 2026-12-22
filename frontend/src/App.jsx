

import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { BrowserRouter, Routes, Route, NavLink, useNavigate, useLocation } from "react-router-dom";
import jsPDF from "jspdf";
import { PDF_FONT, registerPdfFonts } from "./ui/pdfFonts";
import autoTable from "jspdf-autotable";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import "./App.css";
import hteLogo from "./assets/hte-logo.jpg";
import hteAddress from "./assets/hte-address.png";
import lastTwoPagesPdf from "./assets/last two page.pdf";
import LoadingSpinner from "./LoadingSpinner";
import "./ui/redesign.css";
import LineItemsTable from "./ui/LineItemsTable";
import LineItemModal from "./ui/LineItemModal";
import LineItemDetailsPanel from "./ui/LineItemDetailsPanel";
import RichTextEditor from "./ui/RichTextEditor";
import ProductModal from "./ui/ProductModal";
import DashboardInsights from "./ui/DashboardInsights";
import { buildProductIndex, inferManufacturer } from "./ui/dashboardMath";
import { Hl, RichHl, RichLine, RichTag } from "./ui/highlight";
import { docTagHtml, richLineFor } from "./ui/docRender";
import NoteRichField from "./ui/NoteRichField";
import { hasMatch } from "./ui/highlightText";
import { stripMarkers as stripMarkersForSearch, reconcileLeadBold, displayLeadBold } from "./ui/richText";
import { COLORS as RT_COLORS, HIGHLIGHTS as RT_HIGHLIGHTS, BULLET_GLYPHS, parseInline, markersToPreviewHtml, HL_OFF } from "./ui/richText";
import { displayExt, displayNet, displayQty, lineNumericTotal } from "./ui/format";
import {
  IconActivity, IconBriefcase, IconBuilding, IconCalendar, IconChevronDown, IconChevronRight,
  IconClock, IconDollar, IconFileText, IconHash, IconHelp, IconMapPin, IconMore, IconNote,
  IconSearch, IconTruck, IconUser, IconUsers, IconX,
} from "./ui/icons";

const API =
  import.meta.env.VITE_API_URL || 
  "http://localhost:5000" || "http://127.0.0.1:5000"
  ;

axios.defaults.withCredentials = true;


const emptyQuote = {
  quote_number: "",
  bid_date: "N/A",
  contact: [],
  project: "",
  to_company: "",
  attention: "",
  location: "",
  status: "Draft",
  notes: "",
  showNoSpec: true,
  noSpecMessage: "",
  owner_contact_id: "",
  owner_name: "",
  owner_role: "",
  freight_terms: "FOB",
  freight_note: "",
};

const emptyLineItem = {
  tag: "",
  vendor: "",
  qty: 1,
  description: "",
  item: "",
  type: "",
  series: "",
  model: "",
  part_number: "",
  list_price: 0,
  multiplier: 1,
  markup: 0,
  freight: 0,
  startup: 0,
  surcharge: 0,
  other: 0,
  other_details: "",
  manufacturer: "",
  terms: "FFA",
  notes: "",
  included: false,
  qty_label: "",
  sell_label: "",
  total_label: "",
};

const emptyProduct = {
  tag: "",
  name: "",
  vendor: "",
  manufacturer: "",
  category: "",
  type: "",
  series: "",
  model: "",
  part_number: "",
  description: "",
  list_price: 0,
  multiplier: 1,
  surcharge: 0,
  net_cost: 0,
  notes: "",
  is_active: true,
};

const emptyNote = {
  item: "",
  type: "",
  category: "",
  series: "",
  model: "",
  text: "",
  note_type: "standard",
  default_selected: false,
  sort_order: 0,
  is_active: true,
};

const emptyCompany = {
  name: "",
  type: "",
  address1: "",
  address2: "",
  city: "",
  state: "",
  zipcode: "",
  notes: "",
  website: "",
  account_number: "",
  tax_id: "",
  payment_terms: "",
  is_active: true,
};

const emptyContact = {
  company_id: "",
  first_name: "",
  last_name: "",
  role: "",
  email: "",
  tel: "",
  mobile: "",
  notes: "",
  is_active: true,
};



/** "Not Started" was retired; old rows display as "Draft" (the API also migrates them). */
function normStatus(status) {
  const s = String(status || "").trim();
  return !s || s === "Not Started" ? "Draft" : s;
}

function money(value) {
  const n = Number(value || 0);
  if (n === 0) return "";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function formatContact(contact) {
  if (!contact) return "";
  if (Array.isArray(contact)) return contact.join(", ");
  try {
    const parsed = JSON.parse(contact);
    return Array.isArray(parsed) ? parsed.join(", ") : String(contact);
  } catch {
    return String(contact);
  }
}

function contactToArray(contact) {
  if (!contact) return [];

  let value = contact;

  while (typeof value === "string") {
    const cleaned = value.trim();

    try {
      value = JSON.parse(cleaned);
    } catch {
      return cleaned
        .replace(/^\[/, "")
        .replace(/\]$/, "")
        .replace(/["']/g, "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    }
  }

  if (Array.isArray(value)) {
    return value
      .flatMap((x) => contactToArray(x))
      .filter(Boolean);
  }

  return [];
}

function quoteTotal(quote) {
  return (quote.line_items || []).reduce(
    (sum, item) => sum + lineNumericTotal(item),
    0
  );
}

const formatMoney = money;


function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();

  const [quotes, setQuotes] = useState([]);
  const [quoteForm, setQuoteForm] = useState(emptyQuote);
  const [editingQuoteId, setEditingQuoteId] = useState(null);
  const [activeQuoteId, setActiveQuoteId] = useState(null);

  const [lineItemForm, setLineItemForm] = useState(emptyLineItem);
  const descriptionRef = useRef(null);
  const tagRef = useRef(null);

  const [editingLineItemId, setEditingLineItemId] = useState(null);
  const [insertAfterId, setInsertAfterId] = useState(null);
  const [lineVendorResults, setLineVendorResults] = useState([]);
  const [lineManufacturerResults, setLineManufacturerResults] = useState([]);
  const [dashMenuQuoteId, setDashMenuQuoteId] = useState(null);
  const [outsideSalesOpen, setOutsideSalesOpen] = useState(false);
  const [salesQuery, setSalesQuery] = useState("");
  const outsideSalesRef = useRef(null);
  const outsideSalesNames = [
    "Mike Llorence",
    "Phil Haas",
    "Luke Hanzlik",
    "Alex White",
    "Mark Labitad",
    "Rhiannon Canas",
    "Megan McCabe",
    "Hazel Caling",
    "Austin Amato",
    "Lance Amato",
    "Jesus Quintero",
  ];
  const HEADER_MAX = 40;
  const [lineSearchText, setLineSearchText] = useState("");
  const [detailItem, setDetailItem] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [quoteMenuOpen, setQuoteMenuOpen] = useState(false);
  const [lineClipboard, setLineClipboard] = useState(() => {
    try {
      const raw = window.localStorage.getItem("quotiq.lineClipboard");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [companies, setCompanies] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [products, setProducts] = useState([]);
  const [notes, setNotes] = useState([]);

  const [lineProductResults, setLineProductResults] = useState([]);
  const [lineProductSearchMessage, setLineProductSearchMessage] = useState("");

  const [dashSearch, setDashSearch] = useState("");
  const [dashStatus, setDashStatus] = useState("");
  const [dashSort, setDashSort] = useState("id");
  const [dashDirection, setDashDirection] = useState("desc");
  const [dashSalesman, setDashSalesman] = useState("");
  const [dashColumnFilters, setDashColumnFilters] = useState({ sales: "", customer: "", location: "", status: "" });
  const [dashColumnOpen, setDashColumnOpen] = useState("");
  const [dashColumnQuery, setDashColumnQuery] = useState("");
  const dashColumnRef = useRef(null);

  const [productSearch, setProductSearch] = useState("");
  const [productFilters, setProductFilters] = useState({ category: "", type: "", series: "", model: "", vendor: "" });
  const [productFilterOpen, setProductFilterOpen] = useState("");
  const [productFilterQuery, setProductFilterQuery] = useState("");
  const productFilterRef = useRef(null);
  const [productFilterOptions, setProductFilterOptions] = useState({ category: [], type: [], series: [], model: [], vendor: [] });
  const [noteSearch, setNoteSearch] = useState("");
  const emptyNoteFilters = { item: "", type: "", category: "", series: "", model: "", note_type: "" };
  const [noteFilters, setNoteFilters] = useState(emptyNoteFilters);
  const [noteFilterOptions, setNoteFilterOptions] = useState({ item: [], type: [], category: [], series: [], model: [], note_type: [] });
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [productSaving, setProductSaving] = useState(false);
  const [dashHl, setDashHl] = useState({ search: "", line: "" });
  const productIndex = useMemo(() => buildProductIndex(products), [products]);
  const savedVendorNames = useMemo(() => (
    [...new Set(
      companies
        .filter((c) => String(c.type || "").toLowerCase() === "vendor")
        .map((c) => String(c.name || "").trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b))
  ), [companies]);

  const hteOwnerContacts = useMemo(() => {
    const isHte = (name) => {
      const n = String(name || "").trim().toLowerCase();
      return n === "heat transfer equipment company, inc." || n.includes("heat transfer equipment company");
    };
    const hteCompanyIds = new Set(companies.filter((c) => isHte(c.name)).map((c) => c.id));
    return contacts
      .filter((c) => c.is_active !== false && (hteCompanyIds.has(c.company_id) || isHte(c.company_name)))
      .map((c) => ({
        ...c,
        full_name: [c.first_name, c.last_name].filter(Boolean).join(" ").trim(),
      }))
      .filter((c) => c.full_name)
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [companies, contacts]);

  const productSuggestOptions = useMemo(() => {
    const uniq = (key) => [...new Set(products.map((row) => String(row[key] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const base = Object.fromEntries(["name", "category", "type", "vendor", "manufacturer", "series", "model", "part_number"].map((k) => [k, uniq(k)]));
    base.vendor = [...new Set([...savedVendorNames, ...base.vendor])].sort((a, b) => a.localeCompare(b));
    base.manufacturer = [...new Set([...savedVendorNames, ...base.manufacturer])].sort((a, b) => a.localeCompare(b));
    return base;
  }, [products, savedVendorNames]);
  const [companySearch, setCompanySearch] = useState("");
  const [contactSearch, setContactSearch] = useState("");

  const [companyResults, setCompanyResults] = useState([]);
const [companySearchMessage, setCompanySearchMessage] = useState("");
const [selectedCompanyId, setSelectedCompanyId] = useState(null);

const [contactResults, setContactResults] = useState([]);
const [contactSearchMessage, setContactSearchMessage] = useState("");

  const [productForm, setProductForm] = useState(emptyProduct);
  const [editingProductId, setEditingProductId] = useState(null);

  const [noteForm, setNoteForm] = useState(emptyNote);
  const [editingNoteId, setEditingNoteId] = useState(null);

  const [companyForm, setCompanyForm] = useState(emptyCompany);
  const [editingCompanyId, setEditingCompanyId] = useState(null);

  const [contactForm, setContactForm] = useState(emptyContact);
  const [editingContactId, setEditingContactId] = useState(null);

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteLineItem, setNoteLineItem] = useState(null);
  const [noteDrafts, setNoteDrafts] = useState([]);

const [noteModalSearch, setNoteModalSearch] = useState("");

const [projectResults, setProjectResults] = useState([]);
const [projectSearchMessage, setProjectSearchMessage] = useState("");

const [dashLineSearch, setDashLineSearch] = useState("");
const [dashCustomer, setDashCustomer] = useState("");
const [dashLocation, setDashLocation] = useState("");
const [dashQuoteDateFrom, setDashQuoteDateFrom] = useState("");
const [dashQuoteDateTo, setDashQuoteDateTo] = useState("");
const [dashBidDateFrom, setDashBidDateFrom] = useState("");
const [dashBidDateTo, setDashBidDateTo] = useState("");
const [copiedQuote, setCopiedQuote] = useState(null);
const [showCopiedRequired, setShowCopiedRequired] = useState(false);
const [draftCopiedLineItems, setDraftCopiedLineItems] = useState([]);
const [dashPage, setDashPage] = useState(1);
const [deletingQuoteId, setDeletingQuoteId] = useState(null);
const [dashboardMessage, setDashboardMessage] = useState("");
const [quoteBusy, setQuoteBusy] = useState(false);
const [quoteMessage, setQuoteMessage] = useState("");

const [lineItemBusy, setLineItemBusy] = useState(false);
const [lineItemMessage, setLineItemMessage] = useState("");
const [deletingLineItemId, setDeletingLineItemId] = useState(null);
const [locationResults, setLocationResults] = useState([]);
const [activeLookupField, setActiveLookupField] = useState(null);
const [locationSearchMessage, setLocationSearchMessage] = useState("");
const [currentUser, setCurrentUser] = useState(null);
const [loading, setLoading] = useState(false);
// Add this near line ~140 (after dashPage)
const [crudPage, setCrudPage] = useState(1);
const crudPageSize = 10;
const [loginForm, setLoginForm] = useState({
  email: "",
  password: "",
});
const [loginMessage, setLoginMessage] = useState("");
const dashPageSize = 10;

  const activeQuote = quotes.find((q) => q.id === activeQuoteId);
  const isCopyDraft = draftCopiedLineItems.length > 0 && !activeQuoteId;

  const isCopiedQuoteReadyToSave =
  !showCopiedRequired ||
  (
    String(quoteForm.to_company || "").trim() &&
    String(quoteForm.attention || "").trim() &&
    contactToArray(quoteForm.contact).length > 0
  );

  const calculatedPreview = useMemo(() => {
    const list = Number(lineItemForm.list_price || 0);
    const multiplier = Number(lineItemForm.multiplier || 1);
    const markup = Number(lineItemForm.markup || 0);
    const freight = Number(lineItemForm.freight || 0);
    const startup = Number(lineItemForm.startup || 0);
    const surcharge = Number(lineItemForm.surcharge || 0);
    const other = Number(lineItemForm.other || 0);
    const qty = lineItemForm.qty_label
      ? 0
      : (lineItemForm.qty === "" || lineItemForm.qty === null || lineItemForm.qty === undefined ? 1 : Number(lineItemForm.qty));
    const net = list * (1 + surcharge) * multiplier;
    const sell = Math.round(net * (1 + markup) + freight + startup + other);
    const totalBlocked = Boolean(lineItemForm.qty_label || lineItemForm.sell_label || lineItemForm.total_label);
    return { net, sell, total: totalBlocked ? 0 : sell * qty };
  }, [lineItemForm]);

  useEffect(() => {
    checkLogin();
  }, []);

  useEffect(() => {
    if (!dashColumnOpen) return undefined;
    const close = (event) => {
      if (dashColumnRef.current && !dashColumnRef.current.contains(event.target)) {
        setDashColumnOpen("");
        setDashColumnQuery("");
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [dashColumnOpen]);

  useEffect(() => {
    const closeLookups = (event) => {
      const target = event.target;
      if (target && target.closest && target.closest(".lookup-field, .vendor-lookup, .sales-picker")) return;
      setProjectResults([]);
      setCompanyResults([]);
      setContactResults([]);
      setLocationResults([]);
      setLineProductResults([]);
      setLineVendorResults([]);
      setActiveLookupField(null);
    };
    document.addEventListener("mousedown", closeLookups);
    return () => document.removeEventListener("mousedown", closeLookups);
  }, []);

  useEffect(() => {
    if (!productFilterOpen) return undefined;
    const close = (event) => {
      if (productFilterRef.current && !productFilterRef.current.contains(event.target)) {
        setProductFilterOpen("");
        setProductFilterQuery("");
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [productFilterOpen]);

  useEffect(() => {
    if (!outsideSalesOpen) return undefined;
    const close = (event) => {
      if (outsideSalesRef.current && !outsideSalesRef.current.contains(event.target)) {
        setOutsideSalesOpen(false);
        setSalesQuery("");
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        setOutsideSalesOpen(false);
        setSalesQuery("");
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [outsideSalesOpen]);

  useEffect(() => {
  if (!currentUser) return;

  if (location.pathname === "/dashboard") {
    fetchQuotes();
    fetchProducts(); // used to resolve manufacturers for the dashboard insights
    fetchContacts(); // used to include email & phone in PDF CONTACT row
    fetchCompanies();
  }

  if (location.pathname === "/") {
    fetchQuotes();
    fetchProducts(); // manufacturer suggestions for line items
    fetchCompanies(); // vendor notes tooltip & HTE owner contacts
    fetchContacts(); // owner dropdown & PDF CONTACT email/phone
  }

  if (location.pathname === "/companies") {
    fetchCompanies();
  }

  if (location.pathname === "/contacts") {
    fetchContacts();
    fetchCompanies(); // needed for company dropdown in contacts
  }

  if (location.pathname === "/products") {
    fetchProducts();
    fetchCompanies(); // vendor/manufacturer auto-suggest from saved vendors
  }

  if (location.pathname === "/notes") {
    fetchNotes();
  }
}, [currentUser, location.pathname]);

  useEffect(() => {
    if (!dashMenuQuoteId) return undefined;
    const close = (e) => {
      if (!e.target.closest?.(".dash-menu-wrap")) setDashMenuQuoteId(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [dashMenuQuoteId]);

  async function fetchQuotes(params = {}) {
    const res = await axios.get(`${API}/quotes`, { params });
    setQuotes(res.data.map((q) => ({ ...q, status: normStatus(q.status) })));
  }

  async function refreshActiveQuote(id = activeQuoteId) {
  if (!id) return;

  const res = await axios.get(`${API}/quotes/${id}`);

  setQuotes((prev) =>
    prev.map((q) => (q.id === id ? { ...res.data, status: normStatus(res.data.status) } : q))
  );
}


async function fetchDashboard() {
  setLoading(true);

  try {
    setDashPage(1);
    setDashHl({ search: dashSearch, line: dashLineSearch });

    await fetchQuotes({
      search: dashSearch,
      line_search: dashLineSearch,
      status: dashStatus,
      customer: dashCustomer,
      location: dashLocation,
      salesman: dashSalesman,
      quote_date_from: dashQuoteDateFrom,
      quote_date_to: dashQuoteDateTo,
      bid_date_from: dashBidDateFrom,
      bid_date_to: dashBidDateTo,
      sort_by: dashSort,
      direction: dashDirection,
    });
  } finally {
    setLoading(false);
  }
}

async function clearDashboardFilters() {
  setDashHl({ search: "", line: "" });
  setDashSearch("");
  setDashLineSearch("");
  setDashStatus("");
  setDashCustomer("");
  setDashLocation("");
  setDashSalesman("");
  setDashColumnFilters({ sales: "", customer: "", location: "", status: "" });
  setDashColumnOpen("");
  setDashColumnQuery("");
  setDashQuoteDateFrom("");
  setDashQuoteDateTo("");
  setDashBidDateFrom("");
  setDashBidDateTo("");
  setDashSort("id");
  setDashDirection("desc");
  setDashPage(1);

  await fetchQuotes({
    search: "",
    line_search: "",
    status: "",
    customer: "",
    location: "",
    salesman: "",
    quote_date_from: "",
    quote_date_to: "",
    bid_date_from: "",
    bid_date_to: "",
    sort_by: "id",
    direction: "desc",
  });
}

  async function fetchCompanies(search = "") {
    const res = await axios.get(`${API}/companies`, { params: { search } });
    setCompanies(res.data);
  }

  async function fetchContacts(search = "") {
    const res = await axios.get(`${API}/contacts`, { params: { search } });
    setContacts(res.data);
  }

  async function searchQuoteCompanies(term) {
  setQuoteForm((prev) => ({
    ...prev,
    to_company: term,
    attention: "",
  }));

  setSelectedCompanyId(null);
  setContactResults([]);
  setContactSearchMessage("");

  if (!term || term.length < 2) {
    setCompanyResults([]);
    setCompanySearchMessage("");
    return;
  }

  const res = await axios.get(`${API}/companies`, {
    params: { search: term },
  });

  setCompanyResults(res.data);

  if (res.data.length === 0) {
    setCompanySearchMessage("No company found yet. You can still type manually.");
  } else {
    setCompanySearchMessage("");
  }
}

function selectQuoteCompany(company) {
  setQuoteForm((prev) => ({
    ...prev,
    to_company: company.name,
    attention: "",
  }));

  setSelectedCompanyId(company.id);
  setCompanyResults([]);
  setCompanySearchMessage("");
}

async function searchQuoteContacts(term) {
  setQuoteForm((prev) => ({
    ...prev,
    attention: term,
  }));

  if (!selectedCompanyId) {
    setContactResults([]);
    setContactSearchMessage("Select a company first to search contacts.");
    return;
  }

  if (!term || term.length < 1) {
    setContactResults([]);
    setContactSearchMessage("");
    return;
  }

  const res = await axios.get(`${API}/contacts`, {
    params: {
      company_id: selectedCompanyId,
      search: term,
    },
  });

  setContactResults(res.data);

  if (res.data.length === 0) {
    setContactSearchMessage("No contact found for this company. You can still type manually.");
  } else {
    setContactSearchMessage("");
  }
}

async function searchQuoteProjects(term) {
  setQuoteForm((prev) => ({
    ...prev,
    project: term,
  }));

  if (!term || term.length < 2) {
    setProjectResults([]);
    setProjectSearchMessage("");
    return;
  }

  const matches = quotes
    .filter((q) =>
      String(q.project || "").toLowerCase().includes(term.toLowerCase())
    )
    .map((q) => q.project)
    .filter(Boolean);

  const uniqueProjects = [...new Set(matches)];

  setProjectResults(uniqueProjects);

  if (uniqueProjects.length === 0) {
    setProjectSearchMessage("No existing project found. You can still type manually.");
  } else {
    setProjectSearchMessage("");
  }
}

function uniqueProductValues(field, term) {
  if (!term || term.length < 1) return [];

  const seen = new Set();

  return products
    .map((p) => String(p[field] || "").trim())
    .filter(Boolean)
    .filter((value) =>
      value.toLowerCase().includes(term.toLowerCase())
    )
    .filter((value) => {
      const key = value.toLowerCase();

      if (seen.has(key)) return false;

      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function uniqueCompanyValues(field, term) {
  if (!term || term.length < 1) return [];

  const seen = new Set();

  return companies
    .map((c) => String(c[field] || "").trim())
    .filter(Boolean)
    .filter((value) =>
      value.toLowerCase().includes(term.toLowerCase())
    )
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function uniqueNoteValues(field, term) {
  if (!term || term.length < 1) return [];

  const seen = new Set();

  return notes
    .map((n) => String(n[field] || "").trim())
    .filter(Boolean)
    .filter((value) =>
      value.toLowerCase().includes(term.toLowerCase())
    )
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function selectQuoteProject(project) {
  setQuoteForm((prev) => ({
    ...prev,
    project,
  }));

  setProjectResults([]);
  setProjectSearchMessage("");
}

async function addQuoteCompany() {
  const name = String(quoteForm.to_company || "").trim();

  if (!name) {
    alert("Type a company name first.");
    return;
  }

  const res = await axios.post(`${API}/companies`, {
    name,
    type: "contractor",
    is_active: true,
  });

  const company = res.data;

  setQuoteForm((prev) => ({
    ...prev,
    to_company: company.name,
    attention: "",
  }));

  setSelectedCompanyId(company.id);
  setCompanyResults([]);
  setCompanySearchMessage("");
  await fetchCompanies();
}

async function addQuoteContact() {
  if (!selectedCompanyId) {
    alert("Select or add a company first.");
    return;
  }

  const fullName = String(quoteForm.attention || "").trim();

  if (!fullName) {
    alert("Type a contact name first.");
    return;
  }

  const parts = fullName.split(" ");
  const firstName = parts[0] || "";
  const lastName = parts.slice(1).join(" ");

  const res = await axios.post(`${API}/contacts`, {
    company_id: selectedCompanyId,
    first_name: firstName,
    last_name: lastName,
    is_active: true,
  });

  const contact = res.data;
  const name = `${contact.first_name || ""} ${contact.last_name || ""}`.trim();

  setQuoteForm((prev) => ({
    ...prev,
    attention: name,
  }));

  setContactResults([]);
  setContactSearchMessage("");
  await fetchContacts();
}

function selectQuoteContact(contact) {
  const fullName = `${contact.first_name || ""} ${contact.last_name || ""}`.trim();

  setQuoteForm((prev) => ({
    ...prev,
    attention: fullName,
  }));

  setContactResults([]);
  setContactSearchMessage("");
}

  async function saveProduct() {
    if (String(productForm.tag || "").length > 200) {
      alert("Tag is too long (200 characters max, including formatting). Please shorten it.");
      return;
    }
    setProductSaving(true);
    try {
      if (editingProductId) await axios.put(`${API}/products/${editingProductId}`, productForm);
      else await axios.post(`${API}/products`, productForm);
      setProductModalOpen(false);
      setEditingProductId(null);
      setProductForm(emptyProduct);
      await fetchProducts(productSearch, productFilters);
    } catch (err) {
      alert(err.response?.data?.error || err.response?.data?.message || "Unable to save. Please try again.");
    } finally {
      setProductSaving(false);
    }
  }

  async function fetchProducts(search = "", filters = productFilters) {
    const res = await axios.get(`${API}/products`, { params: { search, ...filters } });
    setProducts(res.data);
    const hasFilter = Object.values(filters || {}).some(Boolean);
    if (!search && !hasFilter) {
      const uniq = (key) => [...new Set(res.data.map((row) => String(row[key] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      setProductFilterOptions({
        category: uniq("category"),
        type: uniq("type"),
        series: uniq("series"),
        model: uniq("model"),
        vendor: uniq("vendor"),
      });
    }
  }

  async function searchLineProducts(term) {
  if (!term || term.length < 2) {
    setLineProductResults([]);
    setLineProductSearchMessage("");
    return;
  }

  const res = await axios.get(`${API}/products`, {
    params: { search: term },
  });

  setLineProductResults(res.data);

  if (res.data.length === 0) {
    setLineProductSearchMessage("No product found yet. You can still type manually.");
  } else {
    setLineProductSearchMessage("");
  }
}

function selectLineProduct(p) {
  setLineItemForm((prev) => ({
    ...prev,
    item: p.category || "",
    type: p.type || "",
    series: p.series || "",
    model: p.model || "",
    part_number: p.part_number || "",
    vendor: p.vendor || "",
    manufacturer: p.manufacturer || prev.manufacturer || "",
    description: reconcileLeadBold(p.description || "", "", "product"),
    list_price: p.list_price || 0,
    multiplier: p.multiplier || 1,
    surcharge: p.surcharge || 0,
    tag: p.tag || prev.tag,
  }));

  setLineProductResults([]);
  setLineProductSearchMessage("");
  if (p.notes && String(p.notes).trim()) {
  alert(`Product Notes:\n\n${p.notes}`);
}
}

  async function fetchNotes(search = "") {
    const res = await axios.get(`${API}/notes-library`, { params: { search } });
    setNotes(res.data);
    if (!search) {
      const uniq = (key) => [...new Set(res.data.map((row) => String(row[key] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      setNoteFilterOptions({
        item: uniq("item"),
        type: uniq("type"),
        category: uniq("category"),
        series: uniq("series"),
        model: uniq("model"),
        note_type: [...new Set(["standard", "additional", "exception", "internal", ...uniq("note_type")])],
      });
    }
  }

  function updateForm(setter) {
    return (e) => {
      const { name, value, type, checked } = e.target;
      setter((prev) => ({ ...prev, [name]: type === "checkbox" ? checked : value }));
    };
  }

  function stripStyleMarkers(text) {
    let s = String(text || "");
    let prev = null;
    while (s !== prev) {
      prev = s;
      s = s
        .replace(/^\s*!!([\s\S]*?)!!\s*$/g, "$1")
        .replace(/^\*\*([\s\S]*?)\*\*$/g, "$1")
        .replace(/^\/\/([\s\S]*?)\/\/$/g, "$1")
        .replace(/^\[hl\]([\s\S]*?)\[\/hl\]$/g, "$1")
        .replace(/^\[(red|blue|green|black|white|hl-red|hl-green)\]([\s\S]*?)\[\/\1\]$/g, "$2");
    }
    return s
      .replace(/!!/g, "")
      .replace(/\*\*/g, "")
      .replace(/\/\//g, "")
      .replace(/\[hl\]|\[\/hl\]/g, "")
      .replace(/\[\/?(red|blue|green|black|white|hl-red|hl-green)\]/g, "")
      .trim();
  }


  function markersToHtml(value) {
    const esc = (s) => String(s || "")
      .replace(/&/g, "&")
      .replace(/</g, "<")
      .replace(/>/g, ">");
    return String(value || "").split("\n").map((line) => {
      const header = line.match(/^\s*!!([\s\S]*?)!!\s*$/);
      let html = esc(header ? header[1] : line);
      html = html.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>");
      html = html.replace(/\/\/([\s\S]+?)\/\//g, "<em>$1</em>");
      html = html.replace(/\[hl\]([\s\S]+?)\[\/hl\]/g, "<mark>$1</mark>");
      html = html.replace(/\[red\]([\s\S]+?)\[\/red\]/g, '<span style="color:#c80000">$1</span>');
      html = html.replace(/\[blue\]([\s\S]+?)\[\/blue\]/g, '<span style="color:#325aa5">$1</span>');
      html = html.replace(/\[green\]([\s\S]+?)\[\/green\]/g, '<span style="color:#15803d">$1</span>');
      if (header) html = `<strong class="section">${html}</strong>`;
      return html || "<br>";
    }).join("<br>");
  }

  function htmlToMarkers(html) {
    const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
    const inline = (node) => {
      if (node.nodeType === 3) return node.textContent || "";
      if (node.nodeType !== 1) return "";
      const tag = node.tagName.toLowerCase();
      if (tag === "br") return "\n";
      if (tag === "div" || tag === "p") return `\n${Array.from(node.childNodes).map(inline).join("")}`;
      let inner = Array.from(node.childNodes).map(inline).join("");
      const style = node.getAttribute("style") || "";
      const isSection = (tag === "b" || tag === "strong") && /\bsection\b/.test(node.className || "");
      if (isSection) {
        const bare = inner.replace(/\*\*/g, "").replace(/^!!|!!$/g, "").trim();
        return `!!${bare}!!`;
      }
      const bg = tag === "mark" || /background(-color)?:\s*(#ffe56a|yellow|rgb\(\s*255\s*,\s*229\s*,\s*106\s*\))/i.test(style);
      const color = /#c80000|#cc0000|rgb\(200,\s*0,\s*0\)/i.test(style) ? "red"
        : /#1d4ed8|#325aa5|rgb\(29,\s*78,\s*216\)|rgb\(50,\s*90,\s*165\)/i.test(style) ? "blue"
        : /#15803d|rgb\(21,\s*128,\s*61\)/i.test(style) ? "green" : "";
      if (tag === "b" || tag === "strong") inner = `**${inner}**`;
      if (tag === "i" || tag === "em") inner = `//${inner}//`;
      if (bg) inner = `[hl]${inner}[/hl]`;
      if (color) inner = `[${color}]${inner}[/${color}]`;
      return inner;
    };
    const root = doc.body.firstChild;
    const lines = [];
    let buf = "";
    const flush = () => { lines.push(buf); buf = ""; };
    Array.from(root.childNodes).forEach((node) => {
      const tag = node.nodeType === 1 ? node.tagName.toLowerCase() : "";
      if (tag === "br") { flush(); return; }
      if (tag === "div" || tag === "p") {
        if (buf) flush();
        const inner = Array.from(node.childNodes).map(inline).join("").replace(/\n+$/g, "");
        inner.split("\n").forEach((line) => lines.push(line));
        return;
      }
      buf += inline(node);
    });
    if (buf || !lines.length) lines.push(buf);
    return lines.join("\n").replace(/\n+$/g, "");
  }



  function fillStyledFields(tag, description) {
    requestAnimationFrame(() => {
      if (tagRef.current) tagRef.current.innerHTML = markersToHtml(tag);
      if (descriptionRef.current) descriptionRef.current.innerHTML = markersToHtml(description);
    });
  }

  function beginAddLine(afterId) {
    setEditingLineItemId("new");
    setInsertAfterId(afterId || null);
    setLineItemForm(emptyLineItem);
    setLineSearchText("");
    setLineProductResults([]);
    setLineVendorResults([]);
    fillStyledFields("", "");
  }

  function beginEditLine(item) {
    setEditingLineItemId(item.id);
    setInsertAfterId(null);
    setLineItemForm({
      ...emptyLineItem,
      ...item,
      description: reconcileLeadBold(item.description || "", "", "open"),
    });
    setLineSearchText("");
    setLineProductResults([]);
    setLineVendorResults([]);
    fillStyledFields(item.tag || "", item.description || "");
  }

  function cancelLineEdit() {
    setEditingLineItemId(null);
    setInsertAfterId(null);
    setLineItemForm(emptyLineItem);
    setLineSearchText("");
    setLineProductResults([]);
    setLineVendorResults([]);
    setLineManufacturerResults([]);
  }

  async function searchLineVendors(term) {
    setLineItemForm((prev) => ({ ...prev, vendor: term }));
    if (!term || term.length < 2) {
      setLineVendorResults([]);
      return;
    }
    const res = await axios.get(`${API}/companies`, { params: { search: term, type: "vendor" } });
    setLineVendorResults(
      (res.data || []).filter((c) => String(c.type || "").toLowerCase() === "vendor")
    );
  }

  async function searchLineManufacturers(term) {
    setLineItemForm((prev) => ({ ...prev, manufacturer: term }));
    if (!term || term.length < 2) {
      setLineManufacturerResults([]);
      return;
    }
    const res = await axios.get(`${API}/companies`, { params: { search: term, type: "vendor" } });
    setLineManufacturerResults(
      (res.data || []).filter((c) => String(c.type || "").toLowerCase() === "vendor")
    );
  }

  function applyFieldStyle(field, style) {
    const el = field === "tag" ? tagRef.current : descriptionRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const value = (field === "tag" ? lineItemForm.tag : lineItemForm.description) || "";
    if (start === end) {
      alert("Highlight the text first, then click a style.");
      return;
    }
    const inner = stripStyleMarkers(value.slice(start, end));
    let wrapped = inner;
    if (style === "clear") {
      wrapped = inner;
    } else if (style === "header") {
      wrapped = `!!${inner}!!`;
    } else if (style === "bold") {
      wrapped = `**${inner}**`;
    } else if (style === "italic") {
      wrapped = `//${inner}//`;
    } else if (style === "highlight") {
      wrapped = `[hl]${inner}[/hl]`;
    } else if (style === "red" || style === "blue" || style === "green") {
      wrapped = `[${style}]${inner}[/${style}]`;
    } else {
      return;
    }
    const next = value.slice(0, start) + wrapped + value.slice(end);
    setLineItemForm((prev) => ({
      ...prev,
      [field]: next,
      ...(style === "header" && field === "description" ? { qty: 0 } : {}),
    }));
    requestAnimationFrame(() => {
      el.focus();
      const innerStart = start + (wrapped.length - inner.length) / 2;
      // Put caret after the styled text so the next click does not wrap markers.
      el.setSelectionRange(start + wrapped.length, start + wrapped.length);
    });
  }

  function handleQuoteContactInput(e) {
    const value = e.target.value;
    const arr = value.split(",").map((x) => x.trim()).filter(Boolean);
    setQuoteForm((prev) => ({ ...prev, contact: arr }));
  }

async function saveQuote(e) {
  e.preventDefault();

  if (!isCopiedQuoteReadyToSave) return;

  setQuoteBusy(true);
  setQuoteMessage(editingQuoteId ? "Updating quote..." : "Saving new quote...");

    const freightTermsValue =
    quoteForm.freight_terms === "CUSTOM" ||
    (quoteForm.freight_terms !== "FOB" && quoteForm.freight_terms !== "FFA")
      ? String(quoteForm.freight_note || "").trim()
      : quoteForm.freight_terms || "FOB";

  const quoteNumber = String(quoteForm.quote_number || "").trim();
  if (!quoteNumber) {
    setQuoteBusy(false);
    setQuoteMessage("Enter a quote number before saving.");
    setTimeout(() => setQuoteMessage(""), 5000);
    return;
  }

  const payload = {
    ...quoteForm,
    quote_number: quoteNumber,
    bid_date: quoteForm.bid_date || "N/A",
    freight_terms: freightTermsValue,
  };


  const formFromSavedQuote = (q) => ({
    quote_number: q.quote_number || "",
    bid_date: q.bid_date || "N/A",
    contact: contactToArray(q.contact),
    project: q.project || "",
    to_company: q.to_company || "",
    attention: q.attention || "",
    location: q.location || "",
    freight_terms:
      q.freight_terms === "FOB" || q.freight_terms === "FFA"
        ? q.freight_terms
        : "CUSTOM",
    freight_note:
      q.freight_terms === "FOB" || q.freight_terms === "FFA"
        ? ""
        : q.freight_terms || "",
    status: normStatus(q.status),
    notes: q.notes || "",
    date: q.date || "",
    showNoSpec: q.showNoSpec !== false,
    noSpecMessage: q.noSpecMessage || "",
    owner_contact_id: q.owner_contact_id || "",
    owner_name: q.owner_name || "",
    owner_role: q.owner_role || "",
  });

  try {
    let savedQuoteData = null;
    if (editingQuoteId) {
      const res = await axios.put(`${API}/quotes/${editingQuoteId}`, payload);
      savedQuoteData = res.data;
      setActiveQuoteId(res.data.id);
      setEditingQuoteId(res.data.id);
      setQuoteMessage("Quote updated successfully.");
    } else {
      const res = await axios.post(`${API}/quotes`, payload);
      const newQuoteId = res.data.id;

      for (const item of draftCopiedLineItems) {
        await axios.post(`${API}/quotes/${newQuoteId}/line-items`, {
          tag: item.tag || "",
          vendor: item.vendor || "",
          qty: item.qty || 1,
          qty_label: item.qty_label || "",
          sell_label: item.sell_label || "",
          total_label: item.total_label || "",
          description: item.description || "",
          item: item.item || "",
          type: item.type || "",
          series: item.series || "",
          model: item.model || "",
          part_number: item.part_number || "",
          list_price: item.list_price || 0,
          multiplier: item.multiplier || 1,
          markup: item.markup || 0,
          freight: item.freight || 0,
          startup: item.startup || 0,
          surcharge: item.surcharge || 0,
          other: item.other || 0,
          other_details: item.other_details || "",
          manufacturer: item.manufacturer || "",
          terms: item.terms || "FOB",
          notes: item.notes || "",
          included: item.included || false,
        });
      }

      savedQuoteData = res.data;
      setActiveQuoteId(newQuoteId);
      setEditingQuoteId(newQuoteId);
      setDraftCopiedLineItems([]);
      setCopiedQuote(null);
      setShowCopiedRequired(false);
      setQuoteMessage("Quote saved successfully.");
    }

    if (savedQuoteData) {
      setQuoteForm(formFromSavedQuote(savedQuoteData));
    }
    await fetchQuotes();
    setTimeout(() => setQuoteMessage(""), 2500);
  } catch (err) {
    console.error(err);
    const status = err.response?.status;
    const apiErr = err.response?.data?.error || err.response?.data?.message;
    let message = "Unable to save quote. Please try again.";
    if (status === 409 || /already exist/i.test(String(apiErr || ""))) {
      message = apiErr || `Quote # ${quoteNumber} already exists. Enter a different quote number.`;
    } else if (status === 400 && apiErr) {
      message = apiErr;
    } else if (apiErr) {
      message = apiErr;
    }
    setQuoteMessage(message);
    setQuoteBusy(false);
    setTimeout(() => setQuoteMessage(""), 6000);
    return;
  } finally {
    setQuoteBusy(false);
  }
}


async function editQuote(q) {
  setLoading(true);
  try {
    if (editingQuoteId && editingQuoteId !== q.id) {
      await axios.post(`${API}/quotes/${editingQuoteId}/unlock`);
    }

    const res = await axios.post(`${API}/quotes/${q.id}/lock`);
    const lockedQuote = res.data;

    setEditingQuoteId(lockedQuote.id);
    setActiveQuoteId(lockedQuote.id);

    setQuoteForm({
      quote_number: lockedQuote.quote_number || "",
      bid_date: lockedQuote.bid_date || "N/A",
      contact: contactToArray(lockedQuote.contact),
      project: lockedQuote.project || "",
      to_company: lockedQuote.to_company || "",
      attention: lockedQuote.attention || "",
      location: lockedQuote.location || "",
      freight_terms:
        lockedQuote.freight_terms === "FOB" || lockedQuote.freight_terms === "FFA"
          ? lockedQuote.freight_terms
          : "CUSTOM",
      freight_note:
        lockedQuote.freight_terms === "FOB" || lockedQuote.freight_terms === "FFA"
          ? ""
          : lockedQuote.freight_terms || "",
      status: normStatus(lockedQuote.status),
      notes: lockedQuote.notes || "",
      date: lockedQuote.date || "",
      showNoSpec: lockedQuote.showNoSpec !== false,
      noSpecMessage: lockedQuote.noSpecMessage || "",
      owner_contact_id: lockedQuote.owner_contact_id || "",
      owner_name: lockedQuote.owner_name || "",
      owner_role: lockedQuote.owner_role || "",
    });

    await fetchQuotes();
    navigate("/");
  } catch (err) {
    alert(
      err.response?.data?.error ||
        "This quote is currently being edited by another user."
    );
  } finally {
    setLoading(false);
  }
}

  async function clearQuoteForm() {
  if (editingQuoteId) {
    try {
      await axios.post(`${API}/quotes/${editingQuoteId}/unlock`);
    } catch (err) {
      console.error(err);
    }
  }
    
  setEditingQuoteId(null);
  setActiveQuoteId(null);
  setQuoteForm({
    ...emptyQuote,
    date: new Date().toISOString().split("T")[0],
  });

  setCompanyResults([]);
  setCompanySearchMessage("");
  setSelectedCompanyId(null);
  setContactResults([]);
  setContactSearchMessage("");
  setProjectResults([]);
  setProjectSearchMessage("");

  setLineItemForm(emptyLineItem);
  setEditingLineItemId(null);
}



  async function deleteQuote(id) {
  if (!confirm("Delete this quote?")) return;

  setDeletingQuoteId(id);
  setDashboardMessage("Deleting quote...");

  try {
    await axios.delete(`${API}/quotes/${id}`);

    if (activeQuoteId === id) {
      setActiveQuoteId(null);
    }

    await fetchQuotes();

    setDashboardMessage("Quote deleted successfully.");
  } catch (err) {
    console.error(err);
    setDashboardMessage("Unable to delete quote. Please try again.");
  } finally {
    setDeletingQuoteId(null);

    setTimeout(() => {
      setDashboardMessage("");
    }, 2500);
  }
}

  async function autofillFromProduct(searchTerm) {
    if (!searchTerm || searchTerm.length < 2) return;
    const res = await axios.get(`${API}/products/lookup`, { params: { term: searchTerm } });
    const p = res.data?.[0];
    if (!p) return;

    setLineItemForm((prev) => ({
      ...prev,
      item: p.category || prev.item,
      type: p.type || prev.type,
      series: p.series || prev.series,
      model: p.model || prev.model,
      part_number: p.part_number || prev.part_number,
      vendor: p.vendor || prev.vendor,
      description: p.description || prev.description,
      list_price: p.list_price || 0,
      multiplier: p.multiplier || 1,
      surcharge: p.surcharge || 0,
    }));
  }


  async function saveLineItem(e) {
  if (e && e.preventDefault) e.preventDefault();

  if (!activeQuoteId && !isCopyDraft) return;

  setLineItemBusy(true);
  setLineItemMessage(editingLineItemId ? "Updating line item..." : "Adding line item...");

  try {
    const payload = { ...lineItemForm };
    if (tagRef.current) payload.tag = htmlToMarkers(tagRef.current.innerHTML);
    if (descriptionRef.current) payload.description = htmlToMarkers(descriptionRef.current.innerHTML);
    const descriptionLines = String(payload.description || "").split("\n").map((line) => line.trim()).filter(Boolean);
    if (descriptionLines.some((line) => /^!![\s\S]+!!$/.test(line))) payload.qty = 0;

    if (editingLineItemId && editingLineItemId !== "new") {
      await axios.put(`${API}/line-items/${editingLineItemId}`, payload);
      setEditingLineItemId(null);
      setLineItemMessage("Line item updated successfully.");
    } else if (isCopyDraft) {
      const newItem = { ...payload, id: `draft-${Date.now()}` };
      setDraftCopiedLineItems((prev) => {
        const items = [...prev];
        const at = insertAfterId ? items.findIndex((x) => x.id === insertAfterId) : items.length - 1;
        items.splice(Math.max(at, -1) + 1, 0, newItem);
        return items;
      });
      setEditingLineItemId(null);
      setLineItemMessage("Line item added successfully.");
    } else {
      const res = await axios.post(`${API}/quotes/${activeQuoteId}/line-items`, payload);
      const newId = res.data.id;
      const ids = (activeQuote.line_items || []).map((x) => x.id);
      const at = insertAfterId ? ids.indexOf(insertAfterId) : ids.length - 1;
      ids.splice(Math.max(at, -1) + 1, 0, newId);
      await axios.put(`${API}/quotes/${activeQuoteId}/line-items/reorder`, { item_ids: ids });
      setEditingLineItemId(null);
      setLineItemMessage("Line item added successfully.");
    }

    setInsertAfterId(null);
    setLineSearchText("");
    setLineItemForm(emptyLineItem);
    await refreshActiveQuote();
  } catch (err) {
    console.error(err);
    setLineItemMessage("Unable to save line item. Please try again.");
  } finally {
    setLineItemBusy(false);
    setTimeout(() => setLineItemMessage(""), 2500);
  }
}

  function editLineItem(item) {
    beginEditLine(item);
  }

async function deleteLineItem(id) {
  if (!confirm("Delete this line item?")) return;

  setDeletingLineItemId(id);
  setLineItemMessage("Deleting line item...");

  try {
    await axios.delete(`${API}/line-items/${id}`);
    await refreshActiveQuote();
    setLineItemMessage("Line item deleted successfully.");
  } catch (err) {
    console.error(err);
    setLineItemMessage("Unable to delete line item. Please try again.");
  } finally {
    setDeletingLineItemId(null);
    setTimeout(() => setLineItemMessage(""), 2500);
  }
}


  // ---- Redesigned line items: reorder, bulk copy/delete, paste ----
  async function reorderLineItems(nextItems) {
    if (isCopyDraft) {
      setDraftCopiedLineItems(nextItems);
      return;
    }
    if (!activeQuote) return;
    const quoteId = activeQuote.id;
    // optimistic update so the row settles where it was dropped
    setQuotes((prev) => prev.map((q) => (q.id === quoteId ? { ...q, line_items: nextItems } : q)));
    try {
      await axios.put(`${API}/quotes/${quoteId}/line-items/reorder`, {
        item_ids: nextItems.map((x) => x.id),
      });
    } catch (err) {
      console.error(err);
      setLineItemMessage("Unable to save the new order. Please try again.");
      setTimeout(() => setLineItemMessage(""), 3500);
    }
    await refreshActiveQuote(quoteId);
  }

  async function bulkDeleteLineItems(items, clearSelection) {
    if (!items.length) return;
    if (!confirm(`Delete ${items.length} line item${items.length === 1 ? "" : "s"}?`)) return;
    if (isCopyDraft) {
      const ids = new Set(items.map((x) => x.id));
      setDraftCopiedLineItems((prev) => prev.filter((x) => !ids.has(x.id)));
      clearSelection?.();
      return;
    }
    setLineItemBusy(true);
    setLineItemMessage(`Deleting ${items.length} line item${items.length === 1 ? "" : "s"}...`);
    try {
      for (const item of items) {
        await axios.delete(`${API}/line-items/${item.id}`);
      }
      setLineItemMessage("Line items deleted.");
      clearSelection?.();
    } catch (err) {
      console.error(err);
      setLineItemMessage("Some line items could not be deleted. Please try again.");
    } finally {
      await refreshActiveQuote();
      setLineItemBusy(false);
      setTimeout(() => setLineItemMessage(""), 2500);
    }
  }

  function bulkCopyLineItems(items, clearSelection) {
    if (!items.length) return;
    const copies = items.map((item) => {
      const { id, quote_id, sort_order, ...rest } = item;
      void id; void quote_id; void sort_order;
      return rest;
    });
    setLineClipboard(copies);
    try {
      window.localStorage.setItem("quotiq.lineClipboard", JSON.stringify(copies));
    } catch {
      /* storage full or blocked: clipboard still works for this tab */
    }
    clearSelection?.();
    setLineItemMessage(`${copies.length} line item${copies.length === 1 ? "" : "s"} copied. Click “Paste ${copies.length} copied” on this or another quote.`);
    setTimeout(() => setLineItemMessage(""), 5000);
  }

  async function pasteLineItems() {
    if (!lineClipboard.length) return;
    if (isCopyDraft) {
      setDraftCopiedLineItems((prev) => [
        ...prev,
        ...lineClipboard.map((x, i) => ({ ...x, id: `draft-${Date.now()}-${i}` })),
      ]);
    } else {
      if (!activeQuoteId) return;
      setLineItemBusy(true);
      setLineItemMessage(`Pasting ${lineClipboard.length} line item${lineClipboard.length === 1 ? "" : "s"}...`);
      try {
        for (const copy of lineClipboard) {
          const res = await axios.post(`${API}/quotes/${activeQuoteId}/line-items`, copy);
          const notes = (copy.notes_selected || []).map((n, index) => {
            const { id, line_item_id, ...rest } = n;
            void id; void line_item_id;
            return { ...rest, sort_order: index + 1 };
          });
          if (notes.length) {
            await axios.put(`${API}/line-items/${res.data.id}/notes`, { notes });
          }
        }
        setLineItemMessage("Line items pasted.");
      } catch (err) {
        console.error(err);
        setLineItemMessage("Unable to paste all line items. Please check the list.");
      } finally {
        await refreshActiveQuote();
        setLineItemBusy(false);
        setTimeout(() => setLineItemMessage(""), 2500);
      }
    }
    setLineClipboard([]);
    try { window.localStorage.removeItem("quotiq.lineClipboard"); } catch { /* ignore */ }
  }

  function copyQuote(q) {
  setCopiedQuote(q);
  alert(`Copied ${q.quote_number}. Go to Quote Builder and click Paste Copied Quote.`);
}

function pasteCopiedQuote() {
  if (!copiedQuote) return;

  setShowCopiedRequired(true);
  setEditingQuoteId(null);
  setActiveQuoteId(null);

  setQuoteForm({
    ...emptyQuote,
    date: new Date().toISOString().split("T")[0],
    bid_date: copiedQuote.bid_date || "N/A",
    project: copiedQuote.project || "",
    location: copiedQuote.location || "",
    status: "Draft",
    notes: copiedQuote.notes || "",
    showNoSpec: copiedQuote.showNoSpec !== false,
    noSpecMessage: copiedQuote.noSpecMessage || "",
    owner_contact_id: copiedQuote.owner_contact_id || "",
    owner_name: copiedQuote.owner_name || "",
    owner_role: copiedQuote.owner_role || "",
    to_company: "",
    attention: "",
    contact: [],
  });

  setDraftCopiedLineItems(copiedQuote.line_items || []);
}

  async function openNotesModal(item) {
  setNoteLineItem(item);
  setNoteModalSearch("");

  const clean = (value) =>
    String(value || "")
      .replace(/^\+/, "")
      .trim();

  const terms = [
    clean(item.type),
    clean(item.item),
    clean(item.series),
    clean(item.model),
  ].filter(Boolean);

  let libraryNotes = [];

  for (const term of terms) {
    const res = await axios.get(`${API}/notes-library`, {
      params: { search: term },
    });

    libraryNotes = [...libraryNotes, ...(res.data || [])];
  }

  // remove duplicates
  libraryNotes = libraryNotes.filter(
    (note, index, arr) => index === arr.findIndex((x) => x.id === note.id)
  );

  // keep only notes that match this line item
libraryNotes = libraryNotes.filter((note) => {
  const categoryMatch =
    note.category &&
    item.item &&
    note.category.trim().toLowerCase() ===
      item.item.trim().toLowerCase();

  const seriesMatch =
    note.series &&
    item.series &&
    note.series.trim().toLowerCase() ===
      item.series.trim().toLowerCase();

  const modelMatch =
    note.model &&
    item.model &&
    note.model.trim().toLowerCase() ===
      item.model.trim().toLowerCase();

  return categoryMatch || seriesMatch || modelMatch;
});

  const selectedNotes = item.notes_selected || [];
  const merged = [];

  libraryNotes.forEach((n) => {
    const existing = selectedNotes.find((x) => x.note_library_id === n.id);

    merged.push({
      note_library_id: n.id,
      category: n.category || "",
      label: n.label || "",
      item: n.item || "",
      type: n.type || "",
      series: n.series || "",
      model: n.model || "",
      text: existing?.text || n.text || "",
      note_type: n.note_type || "standard",
      is_custom: false,
      is_selected: existing
        ? existing.is_selected
        : (n.note_type || "standard") === "standard",
      sort_order: existing?.sort_order || n.sort_order || 0,
    });
  });

  selectedNotes
    .filter(
      (x) =>
        !x.note_library_id ||
        !merged.some((m) => m.note_library_id === x.note_library_id)
    )
    .forEach((x) => {
      merged.push({
        ...x,
        category: x.category || "",
        label: x.label || "",
        item: x.item || item.item || "",
        type: x.type || item.type || "",
        series: x.series || item.series || "",
        model: x.model || item.model || "",
        text: x.text || "",
        note_type: x.note_type || "standard",
        is_custom: x.is_custom ?? true,
        is_selected: x.is_selected ?? true,
        sort_order: x.sort_order || 0,
      });
    });

  setNoteDrafts(merged);
  setNoteModalOpen(true);
}

  async function persistLineItemNotes(lineItemId, drafts) {
    if (!lineItemId) return;
    try {
      await axios.put(`${API}/line-items/${lineItemId}/notes`, {
        notes: drafts
          .filter((n) => n.is_selected || n.is_custom)
          .map((n, index) => ({ ...n, sort_order: index + 1 })),
      });
      await refreshActiveQuote();
    } catch (err) {
      console.error("Failed to auto-save line item notes:", err);
    }
  }

  function getSelectedNoteText() {
  return noteDrafts
    .filter((n) => n.is_selected && String(n.text || "").trim())
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
    .map((n) => `- ${String(n.text || "").trim().replace(/^[-•]\s*/, "")}`)
    .join("\n");
}

async function addNotesToDescription() {
  if (!noteLineItem) return;

  const notesText = getSelectedNoteText();

  if (!notesText) {
    alert("Please select at least one note.");
    return;
  }

  const currentDescription = String(noteLineItem.description || "").trim();

  const updatedDescription = currentDescription
    ? `${currentDescription}\n\n${notesText}`
    : notesText;

  await axios.put(`${API}/line-items/${noteLineItem.id}`, {
    ...noteLineItem,
    description: updatedDescription,
  });

  setNoteModalOpen(false);
  setNoteLineItem(null);
  setNoteDrafts([]);
  await refreshActiveQuote();
}

async function addNotesAsSeparateLineItem() {
  if (!activeQuoteId || !noteLineItem) return;

  const notesText = getSelectedNoteText();

  if (!notesText) {
    alert("Please select at least one note.");
    return;
  }

  const payload = {
    ...emptyLineItem,

    tag: "Notes",
    item: "Notes",
    type: "",
    series: noteLineItem.series || "",
    model: noteLineItem.model || "",
    part_number: "",
    vendor: "",

    qty: 0,
    description: notesText,

    list_price: 0,
    multiplier: 1,
    markup: 0,
    freight: 0,
    startup: 0,
    surcharge: 0,
    net_cost: 0,
    sell_price: 0,
    total_price: 0,

    terms: noteLineItem.terms || "FFA",
    included: false,
    insert_after_id: noteLineItem.id,
  };

  await axios.post(`${API}/quotes/${activeQuoteId}/line-items`, payload);

  setNoteModalOpen(false);
  setNoteLineItem(null);
  setNoteDrafts([]);
  await refreshActiveQuote();
}

async function searchQuoteLocations(term) {
  setQuoteForm((prev) => ({
    ...prev,
    location: term,
  }));

  if (!term || term.length < 2) {
    setLocationResults([]);
    return;
  }

  const res = await axios.get(`${API}/locations`, {
    params: { search: term },
  });

  setLocationResults(res.data);
}

function selectQuoteLocation(location) {
  setQuoteForm((prev) => ({
    ...prev,
    location,
  }));

  setLocationResults([]);
  setLocationSearchMessage("");
}

  async function saveCrud(e, endpoint, form, editingId, reset, refresh, setEditing) {
    e.preventDefault();
    try {
      if (editingId) await axios.put(`${API}/${endpoint}/${editingId}`, form);
      else await axios.post(`${API}/${endpoint}`, form);
      reset();
      setEditing(null);
      await refresh();
    } catch (err) {
      const message = err.response?.data?.error || err.response?.data?.message || "Unable to save. Please try again.";
      alert(message);
    }
  }

  async function deleteCrud(endpoint, id, refresh) {
    if (!confirm("Delete this record?")) return;
    await axios.delete(`${API}/${endpoint}/${id}`);
    await refresh();
  }

  async function checkLogin() {
  try {
    const res = await axios.get(`${API}/auth/me`);
    setCurrentUser(res.data.user);
  } catch {
    setCurrentUser(null);
  }
}

async function login(e) {
  e.preventDefault();

  try {
    const res = await axios.post(`${API}/auth/login`, loginForm);
    setCurrentUser(res.data);
    setLoginMessage("");
  } catch {
    setLoginMessage("Invalid email or password.");
  }
}

async function logout() {
  try {
    if (editingQuoteId) {
      await axios.post(
        `${API}/quotes/${editingQuoteId}/unlock`
      );
    }

    await axios.post(`${API}/auth/logout`);

    setCurrentUser(null);
    setEditingQuoteId(null);
    setActiveQuoteId(null);

    setLoginForm({
      email: "",
      password: "",
    });
  } catch (err) {
    console.error(err);
  }
}

if (!currentUser) {
  return (
    <div className="login-page">
      <form className="card login-card" onSubmit={login}>
        <h3>Login</h3>

        <input
          type="email"
          placeholder="Email"
          value={loginForm.email}
          onChange={(e) =>
            setLoginForm((prev) => ({
              ...prev,
              email: e.target.value,
            }))
          }
        />

        <input
          type="password"
          placeholder="Password"
          value={loginForm.password}
          onChange={(e) =>
            setLoginForm((prev) => ({
              ...prev,
              password: e.target.value,
            }))
          }
        />

        <button type="submit" className="btn primary">
          Login
        </button>

        {loginMessage && (
          <div className="required-save-message">
            {loginMessage}
          </div>
        )}
      </form>
    </div>
  );
}

if (loading) {
  return <LoadingSpinner text="Loading..." />;
}


const formatPhoneDisplay = (raw) => {
  const s = String(raw || "").trim();
  if (!s) return "";
  const digits = s.replace(/\D/g, "");
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  return s;
};

// Outside Sales names stored on older quotes can differ from the saved contact name.
const CONTACT_NAME_ALIASES = {
  "mike llorence": "michael llorence",
};
const normalizePersonName = (v) => String(v || "").replace(/\s+/g, " ").trim().toLowerCase();

const contactPdfParts = (contactVal, contactList = contacts) => {
  const names = contactToArray(contactVal);
  const list = Array.isArray(contactList) ? contactList : [];
  const isHte = (c) => /heat transfer equipment/i.test(String(c?.company_name || ""));
  const hasDetails = (c) => Boolean(String(c?.email || "").trim() || String(c?.mobile || "").trim() || String(c?.tel || "").trim());
  return names.map((name) => {
    const rawKey = normalizePersonName(name);
    const key = CONTACT_NAME_ALIASES[rawKey] || rawKey;
    const matches = list.filter((c) => {
      const full = normalizePersonName([c.first_name, c.last_name].filter(Boolean).join(" "));
      return full && (full === key || full === rawKey);
    });
    // Prefer the HTE staff record, then any record that actually has an email/phone.
    const match = [...matches].sort((a, b) =>
      ((isHte(b) ? 2 : 0) + (hasDetails(b) ? 1 : 0)) - ((isHte(a) ? 2 : 0) + (hasDetails(a) ? 1 : 0))
    )[0];
    if (!match) return { name, detail: "" };
    const email = String(match.email || "").trim();
    const phone = formatPhoneDisplay(match.mobile || match.tel);
    const extra = [email, phone].filter(Boolean).join(" | ");
    return { name, detail: extra ? ` | ${extra}` : "" };
  });
};

const sanitizeFilenamePart = (v) =>
  String(v || "").trim().replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ");

const buildQuotePdfFilename = (quote) => {
  const quoteNo = sanitizeFilenamePart(quote?.quote_number) || "quote";
  const projectName = sanitizeFilenamePart(quote?.project);
  const customerName = sanitizeFilenamePart(quote?.to_company);
  const parts = [quoteNo];
  if (projectName && !/^n\/a$/i.test(projectName)) parts.push(projectName);
  if (customerName && !/^n\/a$/i.test(customerName)) parts.push(customerName);
  return `${parts.join(" - ")}.pdf`;
};

const printQuotePdf = async (quote, mode = "preview") => {
  // Always use the full, current saved contacts list for the CONTACT email/phone,
  // even if the in-memory list has not loaded yet or was narrowed by a search.
  let pdfContacts = contacts;
  try {
    const contactsRes = await axios.get(`${API}/contacts`, { params: { search: "" } });
    if (Array.isArray(contactsRes.data)) {
      pdfContacts = contactsRes.data;
      if (contactsRes.data.length !== contacts.length) setContacts(contactsRes.data);
    }
  } catch {
    // fall back to whatever contacts are already loaded
  }
  const doc = new jsPDF("p", "pt", "letter");
  await registerPdfFonts(doc);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const marginLeft = 36;
  const marginRight = 36;
  const contentWidth = pageWidth - marginLeft - marginRight;

  // Strong bottom safety zone – stay above "Page X of Y"
  const bottomSafe = 72;

  // ========== HEADER (Logo + Address) ==========
  const pageHeader = () => {
    doc.addImage(hteLogo, "JPEG", marginLeft, 20, 150, 55);
    doc.addImage(hteAddress, "PNG", pageWidth - marginRight - 230, 38, 230, 55);
  };

  // ========== COLUMN HEADER ==========
  const drawColumnHeader = (startY) => {
    doc.setFillColor(230, 230, 230);
    doc.rect(
      marginLeft - 10,
      startY,
      pageWidth - marginRight + 10 - (marginLeft - 10),
      14,
      "F"
    );

    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);

    const tableTop = startY + 11;

    const colX = [
      marginLeft - 5,
      marginLeft + 98,
      marginLeft + 130,
      pageWidth - marginRight - 92,
      pageWidth - marginRight - 20,
    ];

    doc.text("TAG", colX[0] + 8, tableTop);
    doc.text("QTY", colX[1], tableTop, { align: "center" });
    doc.text("DESCRIPTION", colX[2] + 130, tableTop, { align: "center" });
    doc.text("NET EACH", colX[3], tableTop, { align: "center" });
    doc.text("EXT. TOTAL", colX[4], tableTop, { align: "center" });

    // Extra space after the column header before content starts
    return startY + 34;
  };

  const addNewPage = () => {
    doc.addPage();
    pageHeader();
    y = drawColumnHeader(95);
    doc.setFontSize(8.5);
    return y;
  };

  // ========== PAGE 1 ==========
  pageHeader();

  const titleY = 110;
  const topLineY = titleY - 18;
  const bottomLineY = titleY + 8;

  doc.setDrawColor(20, 80, 60);
  doc.setLineWidth(2);

  const tableLeft = marginLeft;
  const tableRight = pageWidth - marginRight;

  doc.line(tableLeft, topLineY, tableRight, topLineY);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(16);
  doc.text("QUOTATION", pageWidth / 2, titleY, { align: "center" });

  doc.line(tableLeft, bottomLineY, tableRight, bottomLineY);

  let y = bottomLineY + 25;

  autoTable(doc, {
    startY: y,
    margin: { left: marginLeft + 5, right: marginRight + 5 },
    theme: "grid",
    body: [
      [
        "DATE:",
        quote.date
          ? new Date(`${quote.date}T00:00:00`).toLocaleDateString("en-US")
          : "",
        "BID DATE:",
        quote.bid_date || "",
      ],
      ["QUOTE #:", quote.quote_number || "", "TO:", quote.to_company || ""],
      ["CONTACT:", "", "ATTENTION:", quote.attention || ""],
      ["PROJECT:", quote.project || "", "LOCATION:", quote.location || ""],
    ],
    styles: {
      font: PDF_FONT,
      fontSize: 9,
      cellPadding: 4,
      lineColor: [0, 0, 0],
      lineWidth: 0.6,
      textColor: [0, 0, 0],
      valign: "middle",
    },
    columnStyles: {
      0: { cellWidth: 80, fontStyle: "bold", fillColor: [235, 235, 235] },
      1: { cellWidth: 180 },
      2: { cellWidth: 90, fontStyle: "bold", fillColor: [235, 235, 235] },
      3: { cellWidth: 180 },
    },
    // CONTACT row: the cell text is left empty so autoTable never draws or wraps it.
    // We draw "Name | email | phone" ourselves, one line per contact, with the
    // email/phone in a smaller font, shrinking only if the line is still too wide.
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index === 2 && data.column.index === 1) {
        const n = Math.max(1, contactPdfParts(quote.contact, pdfContacts).length);
        data.cell.styles.minCellHeight = n * 13 + 8;
      }
    },
    didDrawCell: (data) => {
      if (data.section !== "body" || data.row.index !== 2 || data.column.index !== 1) return;
      const parts = contactPdfParts(quote.contact, pdfContacts);
      if (!parts.length) return;
      const cell = data.cell;
      const padLeft = typeof cell.padding === "function" ? cell.padding("left") : (cell.padding?.left ?? 4);
      const padRight = typeof cell.padding === "function" ? cell.padding("right") : (cell.padding?.right ?? 4);
      const avail = cell.width - padLeft - padRight;
      const nameSize = 9;
      const detailSize = 6.5;
      const lineStep = 13;
      const blockH = parts.length * lineStep;
      const firstBaseline = cell.y + (cell.height - blockH) / 2 + lineStep / 2 + nameSize * 0.3;
      doc.setFont(PDF_FONT, "normal");
      doc.setTextColor(0, 0, 0);
      parts.forEach((part, i) => {
        const detail = String(part.detail || "");
        doc.setFontSize(nameSize);
        const nameW = doc.getTextWidth(part.name);
        doc.setFontSize(detailSize);
        const detailW = detail ? doc.getTextWidth(detail) : 0;
        let scale = 1;
        if (nameW + detailW > avail && nameW + detailW > 0) {
          scale = Math.max(0.55, avail / (nameW + detailW));
        }
        const yLine = firstBaseline + i * lineStep;
        let x = cell.x + padLeft;
        doc.setFontSize(nameSize * scale);
        doc.text(part.name, x, yLine);
        if (detail) {
          x += doc.getTextWidth(part.name);
          doc.setFontSize(detailSize * scale);
          doc.text(detail, x, yLine);
        }
      });
      doc.setFontSize(9);
      doc.setTextColor(0, 0, 0);
    },
  });

  y = doc.lastAutoTable.finalY + 20;

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.2);

  const paragraphGap = 7;
  const lineHeight = 8.3;

  const addParagraph = (text, options = {}) => {
    doc.setFont(PDF_FONT, options.style || "normal");

    if (options.color) {
      doc.setTextColor(...options.color);
    } else {
      doc.setTextColor(0, 0, 0);
    }

    const lines = doc.splitTextToSize(text, contentWidth);
    doc.text(lines, marginLeft, y);
    y += lines.length * lineHeight + paragraphGap;

    doc.setTextColor(0, 0, 0);
  };

  // Intro paragraphs (kept exactly as original)
  addParagraph(
    "We are pleased to propose the following equipment for your consideration and subject to the engineer’s approval. Our proposal is limited only to that portion of the specifications concerning the equipment we have proposed per the sections and related paragraphs cited in our proposal. On all Heat Transfer Equipment Company’s quotations, where project plans and/or specifications have not been provided, we reserve the right to re-quote once the missing plans are provided to us."
  );

  addParagraph(
    "Pricing is based upon the purchase of ALL equipment, per each manufacturer, on this quotation. If all equipment will not be ordered in full, price is subject to change. It is to not be assumed that any equipment or components, not explicitly written into this quote, even if they are within our scope, are included in the pricing of this quotation. Please discuss with your sales associate if any item is in question.",
    { style: "bold" }
  );

  addParagraph(
    "This quotation is in accordance with the Terms & Conditions listed at the end of this document – H.T.E. does not agree to accept other Terms & Conditions unless noted within this quotation.",
    { style: "bold" }
  );

  addParagraph("Tariff Disclaimer:", {
    style: "bolditalic",
    color: [200, 0, 0],
  });

  addParagraph(
    "At Heat Transfer Equipment, we strive to provide accurate and competitive pricing based on the tariff rates, duties, government-imposed charges, and trade regulations in effect at the time this quote is issued. However, we recognize that global trade conditions and regulatory decisions can change unexpectedly and are outside of any of our control.",
    { style: "bolditalic", color: [200, 0, 0] }
  );

  addParagraph(
    "If new tariffs, duties, taxes, or similar charges are introduced, or if existing ones are modified by any government or regulatory authority (“Tariff Changes”), and these changes result in an increase to the cost of goods, we reserve the right to adjust the pricing of the affected items to reflect those changes.",
    { style: "bolditalic", color: [200, 0, 0] }
  );

  addParagraph(
    "Any tariff-related cost increases that take effect after the quote date will be communicated to you in advance of issuing the final invoice. We will always do our best to provide transparency and timely updates to help you make informed purchasing decisions.",
    { style: "bolditalic", color: [200, 0, 0] }
  );

  addParagraph(
    "If you have any questions or would like to better understand how potential tariff changes may impact your order, please don’t hesitate to contact your Heat Transfer Equipment sales representative. We truly appreciate your business and your understanding as we navigate these evolving conditions together.",
    { style: "bolditalic", color: [200, 0, 0] }
  );

  // green line after tariff
  y += 3;
  doc.setDrawColor(20, 80, 60);
  doc.setLineWidth(2);
  doc.line(marginLeft - 10, y, pageWidth - marginRight + 10, y);
  y += 16;

  doc.setTextColor(0, 0, 0);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(9);
  const customNoSpecMsg = String(quote.noSpecMessage || "").trim();
  const bannerText = customNoSpecMsg || (quote.showNoSpec !== false ? "NO SPECIFICATIONS PROVIDED" : "");
  if (bannerText) {
    const bannerLines = doc.splitTextToSize(bannerText, contentWidth);
    bannerLines.forEach((line) => {
      doc.text(line, pageWidth / 2, y, { align: "center" });
      y += 10;
    });
  }

  // ==================== MANUAL TABLE ====================
  y += 1;

  // First page column header
  y = drawColumnHeader(y);

  doc.setFontSize(8.5);
  const tableLineHeight = 9.8;
  const descMaxWidth = 300;
  const colX = [
    marginLeft - 5,
    marginLeft + 98,
    marginLeft + 130,
    pageWidth - marginRight - 92,
    pageWidth - marginRight - 20,
  ];
  const descLeft = colX[2] + 5;
  const maxW = descMaxWidth - 30;
  const contentBottom = () => pageHeight - bottomSafe;

  // Nested-marker aware tokenizer (see ui/richText.js for the format).
  // User-applied styles combine with defaults (e.g. a red run inside a bullet
  // stays italic). [hl-off] is kept as a sentinel so auto tag highlights can
  // be suppressed.
  const tokenizeStyled = (input) => {
    const defaults = tokenizeStyled._defaults || {};
    return parseInline(input)
      .map((r) => ({
        text: r.text,
        bold: !!r.bold || !!defaults.bold,
        italic: !!r.italic || !!defaults.italic,
        color: (r.color && RT_COLORS[r.color] ? RT_COLORS[r.color].pdf : null) || defaults.color || null,
        highlight: r.highlight === HL_OFF
          ? HL_OFF
          : (r.highlight && RT_HIGHLIGHTS[r.highlight] ? RT_HIGHLIGHTS[r.highlight].pdf : false),
      }))
      .filter((tok) => tok.text);
  };
  const hlFill = (h) => (Array.isArray(h) ? h : [255, 255, 0]);
  const isHl = (h) => h && h !== HL_OFF;
  const sameHl = (a, b) => {
    const ca = hlFill(a);
    const cb = hlFill(b);
    return ca[0] === cb[0] && ca[1] === cb[1] && ca[2] === cb[2];
  };
  // Italic (and bold-italic) glyphs overhang the advance width. Pad highlight
  // rects so a later segment cannot paint over the previous letter.
  const italicOverhang = (span) => (span.italic ? Math.max(1.3, (span.size || 8.5) * 0.18) : 0.3);

  const applySpanFont = (span) => {
    const style = span.italic && span.bold ? "bolditalic" : span.italic ? "italic" : span.bold ? "bold" : "normal";
    doc.setFont(PDF_FONT, style);
    doc.setFontSize(span.size || 8.5);
    if (span.color) doc.setTextColor(...span.color);
    else doc.setTextColor(0, 0, 0);
  };

  const measureSpan = (span, text) => {
    applySpanFont({ ...span, text });
    return doc.getTextWidth(text);
  };

  /** Paint every highlight first, then every glyph, so italic overhang stays visible. */
  const fillHighlightsThenText = (segments) => {
    const rects = [];
    segments.forEach((s) => {
      if (!s.paintHl) return;
      const start = s.x - 1;
      const end = s.x + s.w + 1 + italicOverhang(s);
      const last = rects[rects.length - 1];
      if (last && last.y === s.y && sameHl(last.highlight, s.highlight) && start <= last.end + 0.8) {
        last.end = Math.max(last.end, end);
      } else {
        rects.push({ x: start, y: s.y, end, highlight: s.highlight });
      }
    });
    rects.forEach((r) => {
      doc.setFillColor(...hlFill(r.highlight));
      doc.rect(r.x, r.y - 7.5, Math.max(0.6, r.end - r.x), 10, "F");
    });
    // Draw a line's same-style words as one text() call. jsPDF otherwise
    // emits a BT/ET object per word, and some viewers clip each object to
    // its advance width, cutting the italic overhang of every last letter.
    const runs = [];
    segments.forEach((s) => {
      const last = runs[runs.length - 1];
      const sameStyle = last
        && last.y === s.y
        && !!last.bold === !!s.bold
        && !!last.italic === !!s.italic
        && (last.size || 8.5) === (s.size || 8.5)
        && String(last.color || "") === String(s.color || "")
        && Math.abs((last.x + last.w) - s.x) < 0.2;
      if (sameStyle) {
        last.text += s.text;
        last.w += s.w;
      } else {
        runs.push({ ...s });
      }
    });
    runs.forEach((s) => {
      applySpanFont(s);
      // A trailing space widens the text object so the last italic glyph's
      // overhang is inside the object's width (the space itself has no ink).
      doc.text(s.italic ? `${s.text} ` : s.text, s.x, s.y);
    });
  };

  const drawStyledText = (input, startX, width, extra = {}) => {
    tokenizeStyled._defaults = {
      bold: !!extra.defaultBold,
      italic: !!extra.defaultItalic,
      color: extra.defaultColor || null,
    };
    const tokens = tokenizeStyled(input);
    tokenizeStyled._defaults = {};
    if (!tokens.length) return;
    let cursorX = startX;
    let lineMax = startX + width;
    const baseX = extra.baseX ?? descLeft;
    const baseWidth = extra.baseWidth ?? maxW;

    const pieces = [];
    tokens.forEach((tok) => {
      const parts = tok.text.split(/(\s+)/);
      parts.forEach((part) => {
        if (part) pieces.push({ ...tok, text: part });
      });
    });

    const laid = [];
    const flushPage = () => {
      if (!laid.length) return;
      fillHighlightsThenText(laid.splice(0, laid.length));
    };

    pieces.forEach((piece, idx) => {
      const w = measureSpan(piece, piece.text);
      const bridgesSpace = !piece.text.trim() && isHl(piece.highlight)
        && isHl(pieces[idx - 1]?.highlight) && isHl(pieces[idx + 1]?.highlight);
      if (cursorX > baseX && cursorX + w > lineMax && piece.text.trim()) {
        if (y + tableLineHeight + 2 > contentBottom()) {
          flushPage();
          addNewPage();
        } else {
          y += tableLineHeight;
        }
        cursorX = baseX;
        lineMax = baseX + baseWidth;
      }
      if (y + 2 > contentBottom()) {
        flushPage();
        addNewPage();
        cursorX = baseX;
        lineMax = baseX + baseWidth;
      }
      const paintHl = isHl(piece.highlight) && (piece.text.trim() || (bridgesSpace && cursorX > baseX));
      laid.push({ ...piece, x: cursorX, y, w, paintHl });
      cursorX += w;
    });
    flushPage();
    y += tableLineHeight;
    doc.setTextColor(0, 0, 0);
    doc.setFont(PDF_FONT, "normal");
  };


  const ensureSpace = (needed = tableLineHeight + 2) => {
    if (y + needed > contentBottom()) {
      y = addNewPage();
      doc.setFontSize(8.5);
    }
  };

  const stripLeadMarks = (s) => String(s || "")
    .replace(/\*\*/g, "")
    .replace(/\/\//g, "")
    .replace(/\[hl\]|\[\/hl\]/g, "")
    .replace(/\[\/?(red|blue|green|black|white|hl-red|hl-green)\]/g, "");

  const drawFlowText = (fullText) => {
    const raw = String(fullText || "").replace(/\s+$/, "");
    if (!raw.trim()) return;
    ensureSpace();
    drawStyledText(raw, descLeft, maxW, { baseX: descLeft, baseWidth: maxW });
  };

  const measureFlow = (fullText) => {
    const raw = String(fullText || "").replace(/\s+$/, "");
    if (!raw.trim()) return 0;
    doc.setFontSize(8.5);
    return (doc.splitTextToSize(raw, maxW).length || 1) * tableLineHeight;
  };

  const parseBlocks = (description) => {
    const norm = (description || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    if (!norm.trim()) return [];
    const rawLines = norm.split("\n");
    while (rawLines.length && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
    const blocks = [];
    rawLines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        blocks.push({ type: "blank" });
        return;
      }
      // Only an explicit Header style (!!...!!) is a heading. A line that is just
      // bold (**...**) stays normal-size bold body text.
      const sectionMatch = trimmed.match(/^!!(.+)!!$/);
      if (sectionMatch) {
        blocks.push({
          type: "section",
          text: sectionMatch[1].replace(/\*\*/g, "").trim(),
        });
        return;
      }
      if (trimmed.startsWith("•") || trimmed.startsWith("-")) {
        let bulletContent = trimmed.replace(/^[•-]\s*/, "").trim();
        const red = bulletContent.includes("##");
        if (red) bulletContent = bulletContent.replace(/##/g, "").trim();
        const lead = (line.match(/^\s*/) || [""])[0].replace(/\t/g, "  ").length;
        const level = Math.min(3, Math.floor(lead / 2) + 1);
        blocks.push({ type: "bullet", text: bulletContent, red, level });
        return;
      }
      if (/^NOTES:\s*/i.test(trimmed)) {
        const after = trimmed.replace(/^NOTES:\s*/i, "").trim();
        blocks.push({ type: "notes" });
        if (after) {
          if (after.startsWith("•") || after.startsWith("-")) {
            let bulletContent = after.replace(/^[•-]\s*/, "").trim();
            const red = bulletContent.includes("##");
            if (red) bulletContent = bulletContent.replace(/##/g, "").trim();
            blocks.push({ type: "bullet", text: bulletContent, red });
          } else {
            blocks.push({ type: "flow", text: after });
          }
        }
        return;
      }
      blocks.push({ type: "flow", text: line.replace(/\s+$/, "") });
    });
    return blocks;
  };

  const measureBlocks = (blocks) => {
    let h = 0;
    blocks.forEach((block) => {
      if (block.type === "blank") h += tableLineHeight;
      else if (block.type === "section") h += tableLineHeight + 4;
      else if (block.type === "notes") h += tableLineHeight;
      else if (block.type === "bullet") {
        doc.setFont(PDF_FONT, "italic");
        doc.setFontSize(8.5);
        h += doc.splitTextToSize("• " + block.text, maxW - ((block.level || 1) - 1) * 10).length * tableLineHeight;
      } else if (block.type === "flow") {
        h += measureFlow(block.text);
      }
    });
    return h;
  };

  // ==================== TABLE BODY ====================
  (quote.line_items || []).forEach((item) => {
    const qty = displayQty(item);
    const netPrice = displayNet(item, formatMoney);
    const extPrice = displayExt(item, formatMoney);
    const blocks = parseBlocks(displayLeadBold(item.description));
    const tagText = item.tag || "";
    const tagMaxW = 86;
    const tagSourceLines = String(tagText).replace(/\r\n/g, "\n").split("\n");
    const stripTagMarks = (s) =>
      String(s)
        .replace(/\*\*/g, "")
        .replace(/\/\//g, "")
        .replace(/\[hl\]|\[\/hl\]/g, "")
        .replace(/\[\/?(red|blue|green|black|white|hl-red|hl-green)\]/g, "");
    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(8.5);
    let tagHeight = 0;
    tagSourceLines.forEach((line) => {
      const plain = stripTagMarks(line) || " ";
      tagHeight += Math.max(1, doc.splitTextToSize(plain, tagMaxW).length) * tableLineHeight;
    });
    if (!tagSourceLines.length) tagHeight = tableLineHeight;
    const descHeight = measureBlocks(blocks);
    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(8.5);
    const qtyMaxW = 36;
    const netMaxW = 70;
    const extMaxW = 64;
    const qtyLines = doc.splitTextToSize(qty || " ", qtyMaxW);
    doc.setFont(PDF_FONT, "normal");
    const netLines = doc.splitTextToSize(netPrice || " ", netMaxW);
    doc.setFont(PDF_FONT, "bold");
    const extLines = doc.splitTextToSize(extPrice || " ", extMaxW);
    const amountHeight = Math.max(qtyLines.length, netLines.length, extLines.length) * tableLineHeight;
    const itemHeight = Math.max(tagHeight, descHeight, amountHeight) + 20;
    const usablePage = pageHeight - 118 - bottomSafe;

    // Only start a new page if there is no room for even two lines.
    // Long items fill the rest of this page, then continue on the next.
    if (y + tableLineHeight * 2 > contentBottom()) {
      y = addNewPage();
      doc.setFontSize(8.5);
    }

    const startY = y;
    const itemStartPage = doc.internal.getCurrentPageInfo().pageNumber;

    const tagX = colX[0] + 8;
    const savedY = y;
    y = startY + 1;
    const AUTO_BLUE = [50, 90, 165];
    const SPEC_SIZE = 6.5;
    let markedTag = String(tagText).replace(
      /\(([\s\S]*?Specification[\s\S]*?)\)/gi,
      "[spec]($1)[/spec]"
    );
    markedTag = markedTag.replace(
      /(VE Option|Basis of Design)/gi,
      "[autoBlue]$1[/autoBlue]"
    );
    markedTag = markedTag.replace(/\(Required\)/gi, "[req](Required)[/req]");
    markedTag = markedTag.replace(/^(Option\b.*)$/gim, "[opt]$1[/opt]");
    markedTag = markedTag.replace(/^(Budgetary\b.*)$/gim, "[bud]$1[/bud]");
    const markedLines = markedTag.replace(/\r\n/g, "\n").split("\n");
    let inSpec = false;
    let inBlue = false;
    let inReq = false;
    let inOpt = false;
    let inBud = false;
    markedLines.forEach((sourceLine) => {
      const linePlain = stripTagMarks(
        String(sourceLine)
          .replace(/\[spec\]|\[\/spec\]|\[autoBlue\]|\[\/autoBlue\]|\[req\]|\[\/req\]|\[opt\]|\[\/opt\]|\[bud\]|\[\/bud\]/g, "")
      ).trim();
      const autoHl = /^[A-Za-z]+-\d/.test(linePlain);
      const isOptLine = /^option\b/i.test(linePlain);
      const isBudLine = /^budgetary\b/i.test(linePlain);
      const pieces = String(sourceLine).split(/(\[spec\]|\[\/spec\]|\[autoBlue\]|\[\/autoBlue\]|\[req\]|\[\/req\]|\[opt\]|\[\/opt\]|\[bud\]|\[\/bud\])/);
      const tokens = [];
      pieces.forEach((part) => {
        if (part === "[spec]") { inSpec = true; return; }
        if (part === "[/spec]") { inSpec = false; return; }
        if (part === "[autoBlue]") { inBlue = true; return; }
        if (part === "[/autoBlue]") { inBlue = false; return; }
        if (part === "[req]") { inReq = true; return; }
        if (part === "[/req]") { inReq = false; return; }
        if (part === "[opt]") { inOpt = true; return; }
        if (part === "[/opt]") { inOpt = false; return; }
        if (part === "[bud]") { inBud = true; return; }
        if (part === "[/bud]") { inBud = false; return; }
        if (!part) return;
        const quiet = inSpec || inOpt || inBud || isOptLine || isBudLine;
        const bud = inBud || isBudLine;
        tokenizeStyled._defaults = {
          bold: !quiet,
          italic: inSpec,
          color: bud || inReq ? [200, 0, 0] : inBlue ? AUTO_BLUE : null,
        };
        const rawTokens = tokenizeStyled(part);
        tokenizeStyled._defaults = {};
        rawTokens.forEach((tok) => {
          tokens.push({
            ...tok,
            bold: quiet ? false : true,
            italic: inSpec ? true : !!tok.italic,
            color: bud || inReq ? [200, 0, 0] : inBlue ? AUTO_BLUE : tok.color,
            highlight: inReq || bud || tok.highlight === HL_OFF ? false : (tok.highlight || (autoHl ? [255, 255, 0] : false)),
            size: inSpec || inOpt || isOptLine ? SPEC_SIZE : 8.5,
          });
        });
        if (!rawTokens.length && stripTagMarks(part)) {
          tokens.push({
            text: stripTagMarks(part),
            bold: !quiet,
            italic: inSpec,
            color: bud || inReq ? [200, 0, 0] : inBlue ? AUTO_BLUE : null,
            highlight: inReq || bud ? false : autoHl ? [255, 255, 0] : false,
            size: inSpec || inOpt || isOptLine ? SPEC_SIZE : 8.5,
          });
        }
      });
      let cursorX = tagX;
      const tagLaid = [];
      tokens.forEach((tok) => {
        const bits = tok.text.split(/(\s+)/);
        bits.forEach((bit) => {
          if (!bit) return;
          const w = measureSpan({ ...tok, text: bit }, bit);
          if (cursorX > tagX && cursorX + w > tagX + tagMaxW && bit.trim()) {
            y += tableLineHeight;
            cursorX = tagX;
          }
          tagLaid.push({
            ...tok,
            text: bit,
            x: cursorX,
            y,
            w,
            paintHl: !!(tok.highlight && bit.trim()),
          });
          cursorX += w;
        });
      });
      fillHighlightsThenText(tagLaid);
      y += tableLineHeight;
    });
    const tagEndY = y;
    y = savedY;
    doc.setTextColor(0, 0, 0);
    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(8.5);
    qtyLines.forEach((line, i) => doc.text(line, colX[1], startY + 1 + i * tableLineHeight, { align: "center" }));
    doc.setFont(PDF_FONT, "normal");
    netLines.forEach((line, i) => doc.text(line, colX[3], startY + 1 + i * tableLineHeight, { align: "center" }));
    doc.setFont(PDF_FONT, "bold");
    extLines.forEach((line, i) => doc.text(line, colX[4], startY + 1 + i * tableLineHeight, { align: "center" }));
    const amountEndY = startY + 1 + amountHeight;

    blocks.forEach((block) => {
      if (block.type === "blank") {
        ensureSpace();
        y += tableLineHeight;
      } else if (block.type === "section") {
        doc.setFont(PDF_FONT, "bold");
        doc.setFontSize(11);
        doc.setTextColor(50, 90, 165);
        const headerLines = doc.splitTextToSize(stripLeadMarks(block.text), Math.max(80, maxW));
        const headerCenter = descLeft + maxW / 2;
        headerLines.forEach((line) => {
          ensureSpace(tableLineHeight + 2);
          doc.text(line, headerCenter, y, { align: "center" });
          y += tableLineHeight + 1;
        });
        y += 2;
        doc.setTextColor(0, 0, 0);
        doc.setFontSize(8.5);
        return;
      }
      if (block.type === "notes") {
        ensureSpace();
        doc.setFont(PDF_FONT, "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(0, 0, 0);
        doc.text("NOTES:", descLeft, y);
        y += tableLineHeight;
        return;
      }
      if (block.type === "bullet") {
        const levelShift = ((block.level || 1) - 1) * 10;
        const glyph = `${BULLET_GLYPHS[(block.level || 1) - 1] || "•"} `;
        const bulletIndent = colX[2] + 12 + levelShift;
        const wrapIndent = colX[2] + 17 + levelShift;
        ensureSpace();
        doc.setFont(PDF_FONT, "italic");
        doc.setFontSize(8.5);
        doc.setTextColor(block.red ? 200 : 0, 0, 0);
        doc.text(glyph, bulletIndent, y);
        const prefixW = doc.getTextWidth(glyph);
        drawStyledText(block.text, bulletIndent + prefixW, maxW - prefixW - levelShift, {
          baseX: wrapIndent,
          baseWidth: maxW - 8 - levelShift,
          defaultItalic: true,
          defaultColor: block.red ? [200, 0, 0] : null,
        });
        return;
      }
      if (block.type === "flow") {
        drawFlowText(block.text);
      }
    });

    const samePageAsStart =
      doc.internal.getCurrentPageInfo().pageNumber === itemStartPage;
    if (samePageAsStart) {
      y = Math.max(y, tagEndY || startY, startY + tagHeight, amountEndY) + 16;
    } else {
      y += 16;
    }
  });

  // ==================== PRICING NOTES + TOTAL ====================
  if (y > pageHeight - bottomSafe - 45) {
    y = addNewPage();
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.7);
  doc.line(marginLeft - 10, y, pageWidth - marginRight + 10, y);

  y += 18;

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8);

  const terms = String(quote.freight_terms || "FOB").trim();
  const termsText =
    terms === "FOB"
      ? "FOB ORIGIN"
      : terms === "FFA"
        ? "FFA ORIGIN"
        : terms;

  const priceNote1 = "PRICING DOES NOT INCLUDE SALES TAX";
  const priceNote2 =
    terms === "FOB" || terms === "FFA"
      ? `ALL EQUIPMENT HAS BEEN PRICED: ${termsText}`
      : termsText;

  const drawHighlightedText = (text, yPos) => {
    const textWidth = doc.getTextWidth(text);
    const padding = 4;
    const x = pageWidth - marginRight - textWidth;

    doc.setFillColor(255, 255, 0);
    doc.rect(x - padding, yPos - 6, textWidth + padding * 2, 11, "F");

    doc.setTextColor(0, 0, 0);
    doc.text(text, pageWidth - marginRight, yPos, { align: "right" });
  };

  drawHighlightedText(priceNote1, y);
  y += 14;
  drawHighlightedText(priceNote2, y);
  y += 16;

  // TOTAL
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(12);
  doc.text(`TOTAL: ${formatMoney(quoteTotal(quote))}`, pageWidth - marginRight, y, {
    align: "right",
  });

  // ========== MERGE WITH LAST TWO PAGES ==========
  const quotePdfBytes = doc.output("arraybuffer");
  const quotePdf = await PDFDocument.load(quotePdfBytes);

  const lastPagesBytes = await fetch(lastTwoPagesPdf).then((res) =>
    res.arrayBuffer()
  );
  const lastPagesPdf = await PDFDocument.load(lastPagesBytes);

  const copiedPages = await quotePdf.copyPages(
    lastPagesPdf,
    lastPagesPdf.getPageIndices()
  );

  copiedPages.forEach((page) => {
    quotePdf.addPage(page);
  });

const font = await quotePdf.embedFont(StandardFonts.Helvetica);
const fontBold = await quotePdf.embedFont(StandardFonts.HelveticaBold);

// Signature on second-to-last page (NOTICE page) from selected Quote Owner (with fallback for older quotes)
{
  const pagesNow = quotePdf.getPages();
  if (pagesNow.length >= 2) {
    const signPage = pagesNow[pagesNow.length - 2];
    const ownerContact = quote.owner_contact_id
      ? contacts.find((c) => Number(c.id) === Number(quote.owner_contact_id))
      : null;
    const ownerName =
      String(quote.owner_name || "").trim() ||
      (ownerContact ? [ownerContact.first_name, ownerContact.last_name].filter(Boolean).join(" ").trim() : "");
    const ownerRole =
      String(quote.owner_role || "").trim() ||
      (ownerContact ? String(ownerContact.role || "").trim() : "");
    const qn = String(quote.quote_number || "").toUpperCase();
    const fallbackName = /(?:^|[^A-Z])RC(?:[^A-Z]|$)/.test(qn) ? "Rhiannon Canas" : "Hazel Caling";
    const signerName = ownerName || fallbackName;
    const signerRole = ownerName ? ownerRole : "Inside Sales";
    // Cover the printed "Hazel Caling" and "Inside Sales" lines, then write Owner name & role.
    signPage.drawRectangle({
      x: 34,
      y: 274.8,
      width: 240,
      height: 25.2,
      color: rgb(1, 1, 1),
    });
    signPage.drawText(signerName, {
      x: 36,
      y: 287.8,
      size: 10,
      font: fontBold,
      color: rgb(0, 0, 0),
    });
    if (signerRole) {
      signPage.drawText(signerRole, {
        x: 36,
        y: 276.6,
        size: 9.5,
        font,
        color: rgb(0, 0, 0),
      });
    }
  }
}

// ========== PAGE NUMBERS (bottom right, bold current page) ==========
const totalPages = quotePdf.getPageCount();
const pages = quotePdf.getPages();

pages.forEach((page, index) => {
  const { width } = page.getSize();
  const pageNum = index + 1;
  const textY = 26;
  const size = 10;

  const prefix = "Page ";
  const number = String(pageNum);
  const suffix = ` of ${totalPages}`;

  const prefixWidth = font.widthOfTextAtSize(prefix, size);
  const numberWidth = fontBold.widthOfTextAtSize(number, size);
  const suffixWidth = font.widthOfTextAtSize(suffix, size);

  // Start from the right edge with a small margin
  let x = width - 25 - (prefixWidth + numberWidth + suffixWidth);

  // "Page "
  page.drawText(prefix, {
    x,
    y: textY,
    size,
    font,
    color: rgb(0.15, 0.15, 0.15),
  });
  x += prefixWidth;

  // Bold page number
  page.drawText(number, {
    x,
    y: textY,
    size,
    font: fontBold,
    color: rgb(0.15, 0.15, 0.15),
  });
  x += numberWidth;

  // " of X"
  page.drawText(suffix, {
    x,
    y: textY,
    size,
    font,
    color: rgb(0.15, 0.15, 0.15),
  });
});



  // ========== SAVE / PREVIEW ==========
  const fileName = buildQuotePdfFilename(quote);
  quotePdf.setTitle(fileName.replace(/\.pdf$/i, ""));
  const finalPdfBytes = await quotePdf.save();
  const blob = new Blob([finalPdfBytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);

  if (mode === "download") {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
  } else {
    const win = window.open("", "_blank");
    if (win) {
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      win.document.open();
      win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(fileName)}</title>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; font-family: Inter, system-ui, sans-serif; background: #1e293b; display: flex; flex-direction: column; }
    .bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 14px; background: #0f172a; color: #f8fafc; font-size: 13px; border-bottom: 1px solid #334155; }
    .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dl { background: #16a34a; color: #fff; text-decoration: none; font-weight: 600; padding: 6px 12px; border-radius: 6px; white-space: nowrap; }
    .dl:hover { background: #15803d; }
    iframe { flex: 1; width: 100%; border: 0; }
  </style>
</head>
<body>
  <div class="bar">
    <span class="name">${esc(fileName)}</span>
    <a class="dl" href="${url}" download="${esc(fileName)}">Download PDF</a>
  </div>
  <iframe src="${url}" title="${esc(fileName)}"></iframe>
</body>
</html>`);
      win.document.close();
    } else {
      window.open(url, "_blank");
    }
  }
};

const quoteForPdf = (quote) => {
  const isEditingThis = Boolean(quote && editingQuoteId && quote.id === editingQuoteId);
  return {
    ...quote,
    showNoSpec: isEditingThis ? quoteForm.showNoSpec !== false : quote?.showNoSpec !== false,
    noSpecMessage: isEditingThis ? (quoteForm.noSpecMessage || "") : (quote?.noSpecMessage || ""),
    owner_contact_id: isEditingThis ? quoteForm.owner_contact_id : quote?.owner_contact_id,
    owner_name: isEditingThis ? (quoteForm.owner_name || "") : (quote?.owner_name || ""),
    owner_role: isEditingThis ? (quoteForm.owner_role || "") : (quote?.owner_role || ""),
  };
};

const previewQuotePdf = async (quote) => {
  await printQuotePdf(quoteForPdf(quote), "preview");
};

const downloadQuotePdf = async (quote) => {
  await printQuotePdf(quoteForPdf(quote), "download");
};


  function Dashboard() {
    const dashColumnOptions = {
      sales: [...new Set([
        ...outsideSalesNames,
        ...quotes.flatMap((q) => contactToArray(q.contact)),
      ])].sort(),
      customer: [...new Set(quotes.map((q) => String(q.to_company || "").trim()).filter(Boolean))].sort(),
      location: [...new Set(quotes.map((q) => String(q.location || "").trim()).filter(Boolean))].sort(),
      status: [...new Set([
        "Draft", "In Progress", "Bid Submitted", "Bid Submitted - to Sales", "Not Bidding", "Won", "Lost", "Pending Instruction from Sales",
        ...quotes.map((q) => normStatus(q.status)).filter(Boolean),
      ])].sort(),
    };
    const visibleQuotes = quotes.filter((q) => {
      if (dashColumnFilters.sales && !contactToArray(q.contact).some((name) => name.toLowerCase() === dashColumnFilters.sales.toLowerCase())) return false;
      if (dashColumnFilters.customer && String(q.to_company || "").toLowerCase() !== dashColumnFilters.customer.toLowerCase()) return false;
      if (dashColumnFilters.location && String(q.location || "").toLowerCase() !== dashColumnFilters.location.toLowerCase()) return false;
      if (dashColumnFilters.status && String(q.status || "").toLowerCase() !== dashColumnFilters.status.toLowerCase()) return false;
      return true;
    });
    const totalDashPages = Math.ceil(visibleQuotes.length / dashPageSize) || 1;
    const safeDashPage = Math.min(dashPage, totalDashPages);
    const pagedQuotes = visibleQuotes.slice(
      (safeDashPage - 1) * dashPageSize,
      safeDashPage * dashPageSize
    );

  async function downloadExport(type) {
  // type = "quotes" or "line-items"
  const params = new URLSearchParams({
    search: dashSearch || "",
    line_search: dashLineSearch || "",
    status: dashStatus || "",
    customer: dashCustomer || "",
    location: dashLocation || "",
    salesman: dashSalesman || "",
    quote_date_from: dashQuoteDateFrom || "",
    quote_date_to: dashQuoteDateTo || "",
    bid_date_from: dashBidDateFrom || "",
    bid_date_to: dashBidDateTo || "",
  });

  try {
    const res = await axios.get(`${API}/quotes/export${type === "line-items" ? "-line-items" : ""}`, {
      params,
      responseType: "blob",
    });

    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      type === "line-items"
        ? `line_items_export.xlsx`
        : `quotes_export.xlsx`
    );
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  } catch (err) {
    console.error(err);
    alert("Failed to download export. Please try again.");
  }
}

    return (
      <section className="screen">

        <DashboardInsights quotes={quotes} products={products} />

      <div className="toolbar dashboard-toolbar">
  <input
    placeholder="Search Quote # / Job / Attn"
    value={dashSearch}
    onChange={(e) => { setDashSearch(e.target.value); setDashPage(1); }}
    onKeyDown={(e) => { if (e.key === "Enter") fetchDashboard(); }}
  />

  <input
    placeholder="Search Line Item Description"
    value={dashLineSearch}
    onChange={(e) => { setDashLineSearch(e.target.value); setDashPage(1); }}
    onKeyDown={(e) => { if (e.key === "Enter") fetchDashboard(); }}
  />

  <label>
    Quote Date From
    <input
      type="date"
      value={dashQuoteDateFrom}
      onChange={(e) => { setDashQuoteDateFrom(e.target.value); setDashPage(1); }}
    />
  </label>

  <label>
    Quote Date To
    <input
      type="date"
      value={dashQuoteDateTo}
      onChange={(e) => { setDashQuoteDateTo(e.target.value); setDashPage(1); }}
    />
  </label>

  <label>
    Bid Due From
    <input
      type="date"
      value={dashBidDateFrom}
      onChange={(e) => { setDashBidDateFrom(e.target.value); setDashPage(1); }}
    />
  </label>

  <label>
    Bid Due To
    <input
      type="date"
      value={dashBidDateTo}
      onChange={(e) => { setDashBidDateTo(e.target.value); setDashPage(1); }}
    />
  </label>

  <select value={dashSort} onChange={(e) => { setDashSort(e.target.value); setDashPage(1); }}>
    <option value="id">Created On</option>
    <option value="date">Quote Date</option>
    <option value="bid_date">Bid Due Date</option>
    <option value="status">Status</option>
    <option value="project">Job</option>
    <option value="to_company">Customer</option>
    <option value="attention">Attn</option>
    <option value="location">Location</option>
  </select>

  <select value={dashDirection} onChange={(e) => { setDashDirection(e.target.value); setDashPage(1); }}>
    <option value="desc">Desc</option>
    <option value="asc">Asc</option>
  </select>

  <div className="button-row">
    <button
      className="btn primary"
      type="button"
      onClick={fetchDashboard}
    >
      Search
    </button>

    <button
      type="button"
      className="btn secondary"
      onClick={clearDashboardFilters}
    >
      Clear
    </button>
 <div className="button-row">
     <button
  className="btn download"
  type="button"
  onClick={() => downloadExport("quotes")}
>
  Download Quotes
</button>

<button
  className="btn download"
  type="button"
  onClick={() => downloadExport("line-items")}
>
  Download Line Items
</button>
 </div>
  </div>
</div>
{dashboardMessage && (
  <div className="dashboard-message">
    {dashboardMessage}
  </div>
)}
        <div className="table-wrap">
          {Object.values(dashColumnFilters).some(Boolean) && (
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, padding: "8px 10px 0" }}>
              <span style={{ color: "#475569", fontSize: 12 }}>
                {Object.entries(dashColumnFilters).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(" · ")}
              </span>
              <button
                type="button"
                className="btn secondary"
                style={{ width: "auto", padding: "4px 10px" }}
                onClick={() => {
                  setDashColumnFilters({ sales: "", customer: "", location: "", status: "" });
                  setDashColumnOpen("");
                  setDashColumnQuery("");
                  setDashPage(1);
                }}
              >
                Clear filter
              </button>
            </div>
          )}
          <table className="data-table">
            <thead>
              <tr>
                {[
                  ["sales", "Outside Sales"],
                  ["quote_number", "Quote #"],
                  ["bid_date", "Bid Due Date"],
                  ["created_at", "Created On"],
                  ["status", "Status"],
                  ["project", "Job"],
                  ["customer", "Customer"],
                  ["total", "Total"],
                  ["location", "Location"],
                ].map(([key, label]) => {
                  const canFilter = ["sales", "customer", "location", "status"].includes(key);
                  return (
                    <th key={key}>
                      {canFilter ? (
                        <div ref={dashColumnOpen === key ? dashColumnRef : null} style={{ position: "relative" }}>
                          <button
                            type="button"
                            onClick={() => {
                              setDashColumnQuery("");
                              setDashColumnOpen((open) => open === key ? "" : key);
                            }}
                            style={{ border: 0, background: "transparent", fontWeight: 700, cursor: "pointer", color: dashColumnFilters[key] ? "#1d4ed8" : "inherit" }}
                          >
                            {label}{dashColumnFilters[key] ? `: ${dashColumnFilters[key]}` : " ▾"}
                          </button>
                          {dashColumnOpen === key && (
                            <div style={{ position: "absolute", zIndex: 20, left: 0, top: "100%", minWidth: 210, background: "#fff", border: "1px solid #cbd5e1", borderRadius: 6, boxShadow: "0 8px 18px rgba(0,0,0,.12)" }}>
                              <input
                                autoFocus
                                placeholder={`Type ${label}`}
                                value={dashColumnQuery}
                                onChange={(e) => setDashColumnQuery(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") {
                                    setDashColumnOpen("");
                                    setDashColumnQuery("");
                                  }
                                  if (e.key === "Enter") {
                                    const match = (dashColumnOptions[key] || []).find((value) => value.toLowerCase().includes(dashColumnQuery.trim().toLowerCase()));
                                    if (!match) return;
                                    setDashColumnFilters((prev) => ({ ...prev, [key]: match }));
                                    setDashColumnOpen("");
                                    setDashColumnQuery("");
                                    setDashPage(1);
                                  }
                                }}
                                style={{ width: "100%", boxSizing: "border-box", border: 0, borderBottom: "1px solid #e5e7eb", padding: "6px 8px" }}
                              />
                              <div style={{ maxHeight: 180, overflowY: "auto" }}>
                                <button type="button" style={{ display: "block", width: "100%", textAlign: "left", border: 0, background: "#fff", padding: "6px 8px" }} onClick={() => {
                                  setDashColumnFilters((prev) => ({ ...prev, [key]: "" }));
                                  setDashColumnOpen("");
                                  setDashColumnQuery("");
                                  setDashPage(1);
                                }}>All</button>
                                {(dashColumnOptions[key] || []).filter((value) => value.toLowerCase().includes(dashColumnQuery.trim().toLowerCase())).map((value) => (
                                  <button type="button" key={value} style={{ display: "block", width: "100%", textAlign: "left", border: 0, borderTop: "1px solid #eef1f4", background: dashColumnFilters[key] === value ? "#eef4fb" : "#fff", padding: "6px 8px" }} onClick={() => {
                                    setDashColumnFilters((prev) => ({ ...prev, [key]: value }));
                                    setDashColumnOpen("");
                                    setDashColumnQuery("");
                                    setDashPage(1);
                                  }}><Hl text={value} term={dashColumnQuery} /></button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : label}
                    </th>
                  );
                })}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedQuotes.map((q) => (
                <tr key={q.id}>
                  <td><Hl text={formatContact(q.contact)} term={dashHl.search} /></td>
                  <td><Hl text={q.quote_number} term={dashHl.search} /></td>
                  <td>{q.bid_date}</td>
                  <td>{q.created_at || q.date}</td>
                  <td><span className="pill">{q.status}</span></td>
                  <td>
                    <Hl text={q.project} term={dashHl.search} />
                    {dashHl.search && q.attention && hasMatch(q.attention, dashHl.search) && (
                      <div className="qx-line-hit"><b>Attn:</b><Hl text={q.attention} term={dashHl.search} /></div>
                    )}
                    {dashHl.line && (
                      <div className="qx-line-hits">
                        {(q.line_items || []).filter((li) => hasMatch(stripMarkersForSearch(li.description), dashHl.line)).slice(0, 3).map((li) => (
                          <div className="qx-line-hit" key={li.id}>
                            <RichTag className="qx-hit-tag" value={richLineFor(li.tag) || "Line"} term={dashHl.line} />
                            <RichLine value={li.description} term={dashHl.line} />
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td><Hl text={q.to_company} term={dashHl.search} /></td>
                  
                  <td>{money(q.total)}</td>
                  <td><Hl text={q.location} term={dashHl.search} /></td>
                  <td className="dash-actions-cell">
                    {(() => {
                      const isLockedOther = Boolean(q.locked_by && q.locked_by !== currentUser?.name);
                      const isOpen = dashMenuQuoteId === q.id;
                      const rowIdx = pagedQuotes.indexOf(q);
                      const flipUp = rowIdx >= pagedQuotes.length - 2 && pagedQuotes.length > 3;
                      return (
                        <div className="dash-menu-wrap">
                          <button
                            type="button"
                            className={`li-icon-btn li-more ${isOpen ? "is-open" : ""}`}
                            aria-label={`Actions for ${q.quote_number}`}
                            aria-haspopup="menu"
                            aria-expanded={isOpen}
                            onClick={() => setDashMenuQuoteId(isOpen ? null : q.id)}
                          >
                            <IconMore size={18} />
                          </button>
                          {isLockedOther && (
                            <span className="quote-lock-indicator" title={`${q.locked_by} is currently editing this quote`}>
                              🔒
                            </span>
                          )}
                          {isOpen && (
                            <div className={`dash-menu-pop ${flipUp ? "flip-up" : ""}`} role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="li-menu-item"
                                onClick={() => { setDashMenuQuoteId(null); copyQuote(q); }}
                              >
                                Copy
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="li-menu-item"
                                onClick={() => { setDashMenuQuoteId(null); previewQuotePdf(q); }}
                              >
                                PDF
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="li-menu-item"
                                disabled={isLockedOther}
                                title={isLockedOther ? `${q.locked_by} is currently editing this quote` : "Edit Quote"}
                                onClick={() => { setDashMenuQuoteId(null); editQuote(q); }}
                              >
                                {isLockedOther ? `Locked (${q.locked_by})` : "Edit"}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="li-menu-item danger"
                                disabled={deletingQuoteId === q.id}
                                onClick={() => { setDashMenuQuoteId(null); deleteQuote(q.id); }}
                              >
                                {deletingQuoteId === q.id ? "Deleting…" : "Delete"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pagination">
  <button
    className="btn secondary"
    disabled={safeDashPage === 1}
    onClick={() => setDashPage(Math.max(1, safeDashPage - 1))}
  >
    Previous
  </button>

  <span>
    Page {safeDashPage} of {totalDashPages}
  </span>

  <button
    className="btn secondary"
    disabled={safeDashPage === totalDashPages}
    onClick={() => setDashPage(Math.min(totalDashPages, safeDashPage + 1))}
  >
    Next
  </button>
</div>

        </div>
      </section>
    );
  }

  function Builder() {
    const lineRows = isCopyDraft ? draftCopiedLineItems : (activeQuote?.line_items || []);
    const tagToHtml = (tag) => docTagHtml(tag);
    const statusColor = {
      Draft: "#cbd5e1",
      "Pending Instruction from Sales": "#f59e0b",
      "In Progress": "#3b82f6",
      "Bid Submitted": "#22c55e",
      "Bid Submitted - to Sales": "#22c55e",
      "Not Bidding": "#64748b",
      Won: "#16a34a",
      Lost: "#ef4444",
    }[quoteForm.status] || "#22c55e";
    const fmtDate = (v) => {
      const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : (v || "—");
    };
    const salesList = contactToArray(quoteForm.contact);
    const lineModalOpen = editingLineItemId !== null && editingLineItemId !== undefined;
    const canEditLines = !!activeQuoteId || isCopyDraft;

    return (
  <section className="screen qx">
    <div className="qx-topbar">
      <div className="qx-brand">
        <span className="qx-doc" aria-hidden="true"><IconFileText size={20} /></span>
        <h1>{editingQuoteId ? `Edit Quote ${quoteForm.quote_number || ""}`.trim() : "New Quote"}</h1>
      </div>
      <div className="qx-rel" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {editingQuoteId && (
          <button type="button" className="li-btn li-btn-outline" onClick={clearQuoteForm}>
            + New Quote
          </button>
        )}
        <button type="button" className="qx-help" aria-expanded={helpOpen} aria-haspopup="dialog" onClick={() => setHelpOpen((v) => !v)}>
          <IconHelp size={16} /> Help
        </button>
        {helpOpen && (
          <div className="qx-help-pop" role="dialog" aria-label="Help">
            <button type="button" className="lm-x qx-help-x" aria-label="Close help" onClick={() => setHelpOpen(false)}><IconX size={16} /></button>
            <h4>Quote form tips</h4>
            <ul>
              <li>Pick a Customer first, then search Contacts in that company.</li>
              <li>Outside Sales: type a name and press Enter, or tick names in the list.</li>
              <li>Save the quote, then add line items below.</li>
              <li>Line items: drag ☰ to reorder, hover ⋯ for actions, tick boxes to copy or delete several at once.</li>
            </ul>
          </div>
        )}
      </div>
    </div>

    <div className="qx-grid">
      <form className="qx-card qx-form" onSubmit={saveQuote} aria-label={editingQuoteId ? "Edit quote" : "New quote"}>
        <section className="qx-section" aria-labelledby="qx-pc">
          <h2 id="qx-pc" className="qx-section-title"><IconBriefcase size={18} /> Project &amp; Customer</h2>
          <div className="qx-fields">
            <div className="qx-field qx-span-2">
              <label htmlFor="qx-project">Project</label>
              <div className="lookup-field qx-control has-lead">
                <IconSearch size={16} className="qx-lead" />
                <input
                  id="qx-project"
                  name="project"
                  placeholder="Search or enter a project"
                  value={quoteForm.project}
                  onChange={(e) => searchQuoteProjects(e.target.value)}
                  autoComplete="off"
                />
                {projectResults.length > 0 && (
                  <div className="lookup-results qx-results" role="listbox">
                    {projectResults.slice(0, 8).map((project) => (
                      <button type="button" key={project} className="lookup-option" onClick={() => selectQuoteProject(project)}>
                        <strong><Hl text={project} term={quoteForm.project} /></strong>
                      </button>
                    ))}
                  </div>
                )}
                {projectSearchMessage && <div className="lookup-message qx-hint">{projectSearchMessage}</div>}
              </div>
            </div>

            <div className={`qx-field ${showCopiedRequired && !quoteForm.to_company ? "required-missing" : ""}`}>
              <label htmlFor="qx-customer">Customer</label>
              <div className="lookup-field qx-control has-trail">
                <input
                  id="qx-customer"
                  name="to_company"
                  placeholder="Select customer"
                  value={quoteForm.to_company}
                  onChange={(e) => searchQuoteCompanies(e.target.value)}
                  autoComplete="off"
                />
                <IconChevronRight size={16} className="qx-trail" />
                {companyResults.length > 0 && (
                  <div className="lookup-results qx-results" role="listbox">
                    {companyResults.slice(0, 8).map((company) => (
                      <button type="button" key={company.id} className="lookup-option" onClick={() => selectQuoteCompany(company)}>
                        <strong><Hl text={company.name} term={quoteForm.to_company} /></strong>
                        <span>{company.type || ""}</span>
                      </button>
                    ))}
                  </div>
                )}
                {companySearchMessage && (
                  <div className="qx-results qx-results-msg">
                    <span>{companySearchMessage}</span>
                    <button type="button" className="qx-link-btn" onClick={addQuoteCompany}>Add “{quoteForm.to_company}” as a company</button>
                  </div>
                )}
              </div>
            </div>

            <div className={`qx-field ${showCopiedRequired && !quoteForm.attention ? "required-missing" : ""}`}>
              <label htmlFor="qx-attn">Contact / Attention</label>
              <div className="lookup-field qx-control has-trail has-clear">
                <input
                  id="qx-attn"
                  name="attention"
                  placeholder="Select contact"
                  value={quoteForm.attention}
                  onChange={(e) => searchQuoteContacts(e.target.value)}
                  autoComplete="off"
                />
                {quoteForm.attention && (
                  <button type="button" className="qx-clear" aria-label="Clear contact" onClick={() => { setQuoteForm((prev) => ({ ...prev, attention: "" })); setContactResults([]); }}>
                    <IconX size={14} />
                  </button>
                )}
                <IconChevronRight size={16} className="qx-trail" />
                {contactResults.length > 0 && (
                  <div className="lookup-results qx-results" role="listbox">
                    {contactResults.slice(0, 8).map((contact) => (
                      <button type="button" key={contact.id} className="lookup-option" onClick={() => selectQuoteContact(contact)}>
                        <strong><Hl text={`${contact.first_name || ""} ${contact.last_name || ""}`.trim()} term={quoteForm.attention} /></strong>
                        <span><Hl text={contact.email || ""} term={quoteForm.attention} /></span>
                      </button>
                    ))}
                  </div>
                )}
                {contactSearchMessage && selectedCompanyId && (
                  <div className="qx-results qx-results-msg">
                    <span>{contactSearchMessage}</span>
                    <button type="button" className="qx-link-btn" onClick={addQuoteContact}>Add “{quoteForm.attention}” to {quoteForm.to_company || "this company"}</button>
                  </div>
                )}
              </div>
            </div>

            <div className="qx-field qx-span-2">
              <label htmlFor="qx-location">Location</label>
              <div className="lookup-field qx-control has-trail">
                <input
                  id="qx-location"
                  name="location"
                  placeholder="e.g. San Francisco, CA"
                  value={quoteForm.location}
                  onChange={(e) => searchQuoteLocations(e.target.value)}
                  autoComplete="off"
                />
                <IconChevronRight size={16} className="qx-trail" />
                {locationResults.length > 0 && (
                  <div className="lookup-results qx-results" role="listbox">
                    {locationResults.slice(0, 8).map((loc) => (
                      <button type="button" key={loc} className="lookup-option" onClick={() => selectQuoteLocation(loc)}>
                        <strong><Hl text={loc} term={quoteForm.location} /></strong>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className={`qx-sales ${showCopiedRequired && salesList.length === 0 ? "required-missing" : ""}`}>
            <span className="qx-sales-label" id="qx-sales-label"><IconUsers size={16} /> Outside Sales</span>
            <div className="sales-picker qx-sales-picker" ref={outsideSalesRef}>
              <div className="qx-chips" role="group" aria-labelledby="qx-sales-label">
                {salesList.map((name) => (
                  <span key={name} className="qx-chip">
                    {name}
                    <button
                      type="button"
                      className="qx-chip-x"
                      aria-label={`Remove ${name}`}
                      onClick={() => setQuoteForm((prev) => ({ ...prev, contact: contactToArray(prev.contact).filter((x) => x !== name) }))}
                    >
                      <IconX size={12} />
                    </button>
                  </span>
                ))}
                <input
                  className="qx-chip-input"
                  aria-label="Add outside sales"
                  placeholder={salesList.length ? "Add…" : "Type a name"}
                  value={salesQuery}
                  onFocus={() => setOutsideSalesOpen(true)}
                  onChange={(e) => { setSalesQuery(e.target.value); setOutsideSalesOpen(true); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const query = salesQuery.trim().toLowerCase();
                      if (!query) return;
                      const match = outsideSalesNames.find((name) => name.toLowerCase().includes(query)) || salesQuery.trim();
                      const current = contactToArray(quoteForm.contact);
                      if (!current.includes(match)) current.push(match);
                      setQuoteForm((prev) => ({ ...prev, contact: current }));
                      setSalesQuery("");
                      setOutsideSalesOpen(false);
                    }
                  }}
                />
              </div>
              {outsideSalesOpen && (
                <div className="sales-menu qx-results">
                  {outsideSalesNames
                    .filter((name) => name.toLowerCase().includes(salesQuery.trim().toLowerCase()))
                    .map((name) => (
                      <label key={name} className="sales-row">
                        <input
                          type="checkbox"
                          checked={salesList.includes(name)}
                          onChange={(e) => {
                            const current = contactToArray(quoteForm.contact);
                            if (e.target.checked) { if (!current.includes(name)) current.push(name); }
                            else { const i = current.indexOf(name); if (i > -1) current.splice(i, 1); }
                            setQuoteForm((prev) => ({ ...prev, contact: current }));
                          }}
                        />
                        <span><Hl text={name} term={salesQuery} /></span>
                      </label>
                    ))}
                  {outsideSalesNames.filter((name) => name.toLowerCase().includes(salesQuery.trim().toLowerCase())).length === 0 && (
                    <div className="sales-empty">No match. Press Enter to add this name.</div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="qx-fields" style={{ marginTop: 14 }}>
            <div className="qx-field qx-span-2">
              <label htmlFor="qx-owner">Owner <span className="qx-opt">(Heat Transfer Equipment Company, Inc.)</span></label>
              <div className="qx-control has-trail qx-select">
                <select
                  id="qx-owner"
                  name="owner_contact_id"
                  value={quoteForm.owner_contact_id || ""}
                  onChange={(e) => {
                    const idVal = e.target.value;
                    const picked = hteOwnerContacts.find((c) => String(c.id) === String(idVal));
                    setQuoteForm((prev) => ({
                      ...prev,
                      owner_contact_id: idVal ? Number(idVal) : "",
                      owner_name: picked ? picked.full_name : "",
                      owner_role: picked ? String(picked.role || "").trim() : "",
                    }));
                  }}
                >
                  <option value="">Select owner…</option>
                  {hteOwnerContacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}{c.role ? ` — ${c.role}` : ""}
                    </option>
                  ))}
                </select>
                <IconChevronRight size={16} className="qx-trail" />
              </div>
            </div>
          </div>
        </section>

        <section className="qx-section" aria-labelledby="qx-ds">
          <h2 id="qx-ds" className="qx-section-title"><IconCalendar size={18} /> Dates &amp; Status</h2>
          <div className="qx-fields qx-fields-3">
            <div className="qx-field">
              <label htmlFor="qx-num">Quote #</label>
              <div className="qx-control">
                <input id="qx-num" type="text" name="quote_number" placeholder="Enter quote number" value={quoteForm.quote_number || ""} onChange={updateForm(setQuoteForm)} />
              </div>
            </div>
            <div className="qx-field">
              <label htmlFor="qx-date">Quote Date</label>
              <div className="qx-control">
                <input id="qx-date" type="date" name="date" value={quoteForm.date || ""} onChange={updateForm(setQuoteForm)} />
              </div>
            </div>
            <div className="qx-field">
              <label htmlFor="qx-status">Status</label>
              <div className="qx-control has-lead has-trail qx-select">
                <span className="qx-dot qx-lead" style={{ background: statusColor }} aria-hidden="true" />
                <select id="qx-status" name="status" value={quoteForm.status} onChange={updateForm(setQuoteForm)}>
                  <option>Draft</option>
                  <option>Pending Instruction from Sales</option>
                  <option>In Progress</option>
                  <option>Bid Submitted</option>
                  <option>Bid Submitted - to Sales</option>
                  <option>Not Bidding</option>
                  <option>Won</option>
                  <option>Lost</option>
                </select>
                <IconChevronRight size={16} className="qx-trail" />
              </div>
            </div>
            <div className="qx-field">
              <label htmlFor="qx-bid">Bid Due Date <span className="qx-opt">(blank if none)</span></label>
              <div className="qx-control">
                <input id="qx-bid" type="date" name="bid_date" value={quoteForm.bid_date === "N/A" ? "" : quoteForm.bid_date} onChange={updateForm(setQuoteForm)} />
              </div>
            </div>
            <div className="qx-field">
              <label htmlFor="qx-freight">Freight Terms</label>
              <div className="qx-control has-trail qx-select">
                <select id="qx-freight" name="freight_terms" value={quoteForm.freight_terms || "FOB"} onChange={updateForm(setQuoteForm)}>
                  <option value="FOB">FOB</option>
                  <option value="FFA">FFA</option>
                  <option value="CUSTOM">Custom</option>
                </select>
                <IconChevronRight size={16} className="qx-trail" />
              </div>
            </div>
            {quoteForm.freight_terms === "CUSTOM" && (
              <div className="qx-field qx-span-3">
                <label htmlFor="qx-freight-note">Custom Freight Message</label>
                <textarea id="qx-freight-note" className="qx-textarea" name="freight_note" rows={2} placeholder="Type the freight message to print on the quote" value={quoteForm.freight_note || ""} onChange={updateForm(setQuoteForm)} />
              </div>
            )}
            <div className="qx-field qx-span-3 qx-nospec-row">
              <label className="qx-check-label" htmlFor="qx-show-nospec">
                <input
                  id="qx-show-nospec"
                  type="checkbox"
                  name="showNoSpec"
                  checked={quoteForm.showNoSpec !== false}
                  onChange={updateForm(setQuoteForm)}
                />
                Print “No Specifications Provided”
              </label>
              <div className="qx-nospec-custom">
                <label htmlFor="qx-nospec-custom">Custom Banner Message <span className="qx-opt">(optional — replaces “No Specifications Provided” on PDF when filled)</span></label>
                <div className="qx-control">
                  <input
                    id="qx-nospec-custom"
                    type="text"
                    name="noSpecMessage"
                    placeholder="e.g. Per mechanical plans dated 12/15/2026"
                    value={quoteForm.noSpecMessage || ""}
                    onChange={updateForm(setQuoteForm)}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="qx-section" aria-labelledby="qx-notes">
          <h2 id="qx-notes" className="qx-section-title"><IconNote size={18} /> Notes</h2>
          <RichTextEditor
            variant="notes"
            ariaLabel="Quote notes"
            placeholder="Quote notes"
            value={quoteForm.notes || ""}
            onChange={(v) => setQuoteForm((prev) => ({ ...prev, notes: v }))}
            minHeight={96}
          />
        </section>

        {quoteMessage && <div className="qx-msg" role="status">{quoteMessage}</div>}
        {showCopiedRequired && !isCopiedQuoteReadyToSave && (
          <div className="qx-msg is-warn" role="alert">Complete Customer, Contact / Attention, and Outside Sales before saving the copied quote.</div>
        )}

        <div className="qx-actions">
          <div className="qx-split qx-rel">
            <button className="li-btn li-btn-green qx-split-main" disabled={!isCopiedQuoteReadyToSave || quoteBusy}>
              {quoteBusy ? (editingQuoteId ? "Updating..." : "Saving...") : editingQuoteId ? "Update Quote" : "Create Quote"}
            </button>
            <button
              type="button"
              className="li-btn li-btn-green qx-split-toggle"
              aria-label="More quote actions"
              aria-haspopup="menu"
              aria-expanded={quoteMenuOpen}
              onClick={() => setQuoteMenuOpen((v) => !v)}
            >
              <IconChevronDown size={16} />
            </button>
            {quoteMenuOpen && (
              <div className="li-menu qx-split-menu" role="menu" onMouseLeave={() => setQuoteMenuOpen(false)}>
                <button type="button" role="menuitem" className="li-menu-item" onClick={() => { setQuoteMenuOpen(false); clearQuoteForm(); }}>
                  New Quote / Clear Form
                </button>
                <button type="button" role="menuitem" className="li-menu-item" disabled={!copiedQuote} onClick={() => { setQuoteMenuOpen(false); pasteCopiedQuote(); }}>
                  Paste Copied Quote
                </button>
                {activeQuote && (
                  <>
                    <button type="button" role="menuitem" className="li-menu-item" onClick={() => { setQuoteMenuOpen(false); previewQuotePdf(activeQuote); }}>Preview PDF</button>
                    <button type="button" role="menuitem" className="li-menu-item" onClick={() => { setQuoteMenuOpen(false); downloadQuotePdf(activeQuote); }}>Download PDF</button>
                  </>
                )}
              </div>
            )}
          </div>
          <button type="button" className="li-btn li-btn-outline" onClick={clearQuoteForm}>
            Cancel
          </button>
        </div>
      </form>

      <aside className="qx-card qx-active" aria-labelledby="qx-active-title">
        {(() => {
          const isEditMode = Boolean(editingQuoteId && activeQuote && activeQuote.id === editingQuoteId);
          const previewData = {
            date: quoteForm.date || (isEditMode ? activeQuote.date : ""),
            quote_number: quoteForm.quote_number || (isEditMode ? activeQuote.quote_number : ""),
            contact: quoteForm.contact,
            attention: quoteForm.attention,
            project: quoteForm.project,
            bid_date: quoteForm.bid_date,
            to_company: quoteForm.to_company,
            location: quoteForm.location,
            owner_name: quoteForm.owner_name,
            owner_role: quoteForm.owner_role,
            freight_terms:
              quoteForm.freight_terms === "CUSTOM"
                ? (quoteForm.freight_note || "Custom")
                : (quoteForm.freight_terms || "FOB"),
            notes: quoteForm.notes,
            total: isEditMode ? activeQuote.total : 0,
          };
          return (
            <>
              <div className="qx-active-head">
                <h2 id="qx-active-title" className="qx-section-title">
                  <IconActivity size={18} /> {isEditMode ? "Quote Preview" : "New Quote Preview"}
                </h2>
                {isEditMode && <span className="qx-live" aria-label="Editing"><span className="qx-live-dot" /></span>}
              </div>
              <dl className="qx-kv">
                <div><dt><IconCalendar size={15} /> Date</dt><dd>{fmtDate(previewData.date)}</dd></div>
                <div><dt><IconHash size={15} /> Quote #</dt><dd>{previewData.quote_number || "—"}</dd></div>
                <div><dt><IconUsers size={15} /> Contact</dt><dd>{formatContact(previewData.contact) || "—"}</dd></div>
                <div><dt><IconUser size={15} /> Attn To</dt><dd>{previewData.attention || "—"}</dd></div>
                <div><dt><IconBriefcase size={15} /> Project</dt><dd>{previewData.project || "—"}</dd></div>
                <div><dt><IconClock size={15} /> Bid Date</dt><dd>{previewData.bid_date && previewData.bid_date !== "N/A" ? fmtDate(previewData.bid_date) : "N/A"}</dd></div>
                <div><dt><IconBuilding size={15} /> Customer</dt><dd>{previewData.to_company || "—"}</dd></div>
                <div><dt><IconMapPin size={15} /> Location</dt><dd>{previewData.location || "—"}</dd></div>
                {previewData.owner_name && (
                  <div><dt><IconUser size={15} /> Owner</dt><dd>{previewData.owner_name}{previewData.owner_role ? ` (${previewData.owner_role})` : ""}</dd></div>
                )}
              </dl>
              <div className="qx-total">
                <span><IconDollar size={15} /> Total</span>
                <strong>{Number(previewData.total || 0).toLocaleString("en-US", { style: "currency", currency: "USD" })}</strong>
              </div>
              <dl className="qx-kv">
                <div><dt><IconTruck size={15} /> Freight Terms</dt><dd>{previewData.freight_terms || "—"}</dd></div>
              </dl>
              <div className="qx-active-notes">
                <div className="qx-active-notes-label"><IconNote size={15} /> Notes</div>
                {previewData.notes
                  ? <div className="rt-preview" dangerouslySetInnerHTML={{ __html: markersToPreviewHtml(previewData.notes) }} />
                  : <div className="li-muted">—</div>}
              </div>
              {isEditMode ? (
                <>
                  <div className="qx-badge"><span className="qx-live-dot" /> Live preview of the quote you are editing.</div>
                  <div className="qx-active-actions">
                    <button className="li-btn li-btn-outline" type="button" onClick={() => previewQuotePdf(activeQuote)}>Preview PDF</button>
                    <button className="li-btn li-btn-outline" type="button" onClick={() => downloadQuotePdf(activeQuote)}>Download PDF</button>
                  </div>
                </>
              ) : (
                <p className="li-muted" style={{ marginTop: 10 }}>Fill in the form on the left and click <b>Create Quote</b> to save and add line items.</p>
              )}
            </>
          );
        })()}
      </aside>
    </div>

    <div className={`line-item-wrapper ${!canEditLines ? "disabled-section" : ""}`}>
      {!canEditLines && <div className="disabled-overlay-message">Save or select a quote first.</div>}
      {canEditLines && (
        <LineItemsTable
          items={lineRows}
          tagToHtml={tagToHtml}
          message={lineItemMessage}
          busy={lineItemBusy}
          deletingId={deletingLineItemId}
          clipboardCount={lineClipboard.length}
          onAdd={(afterId) => beginAddLine(afterId)}
          onEdit={(item) => { setDetailItem(null); editLineItem(item); }}
          onView={(item) => setDetailItem(item)}
          canNotes={!isCopyDraft}
          onNotes={(item) => { setDetailItem(null); openNotesModal(item); }}
          onDelete={(item) => {
            if (isCopyDraft) {
              if (!confirm("Delete this line item?")) return;
              setDraftCopiedLineItems((prev) => prev.filter((x) => x.id !== item.id));
            } else deleteLineItem(item.id);
          }}
          onReorder={reorderLineItems}
          onBulkDelete={bulkDeleteLineItems}
          onBulkCopy={bulkCopyLineItems}
          onPaste={pasteLineItems}
          showNoSpec={(editingQuoteId || isCopyDraft ? quoteForm.showNoSpec : activeQuote?.showNoSpec) !== false}
          noSpecMessage={editingQuoteId || isCopyDraft ? (quoteForm.noSpecMessage || "") : (activeQuote?.noSpecMessage || "")}
        />
      )}
    </div>

    <LineItemModal
      open={lineModalOpen}
      mode={editingLineItemId === "new" ? "add" : "edit"}
      form={lineItemForm}
      setForm={setLineItemForm}
      calc={calculatedPreview}
      busy={lineItemBusy}
      onSave={() => saveLineItem()}
      onCancel={cancelLineEdit}
      searchText={lineSearchText}
      onSearch={(v) => { setLineSearchText(v); searchLineProducts(v); }}
      productResults={lineProductResults}
      productMessage={lineProductSearchMessage}
      onPickProduct={(p) => { selectLineProduct(p); setLineSearchText(""); }}
      vendorResults={lineVendorResults}
      onVendorSearch={searchLineVendors}
      onPickVendor={(c) => { setLineItemForm((prev) => ({ ...prev, vendor: c.name })); setLineVendorResults([]); }}
      manufacturerResults={lineManufacturerResults}
      onManufacturerSearch={searchLineManufacturers}
      onPickManufacturer={(c) => { setLineItemForm((prev) => ({ ...prev, manufacturer: c.name })); setLineManufacturerResults([]); }}
      vendorNotes={(() => {
        const vName = String(lineItemForm.vendor || "").trim().toLowerCase();
        if (!vName) return "";
        const match =
          companies.find((c) => String(c.name || "").trim().toLowerCase() === vName && String(c.type || "").toLowerCase() === "vendor") ||
          companies.find((c) => String(c.name || "").trim().toLowerCase() === vName);
        return String(match?.notes || "").trim();
      })()}
      onHeaderApplied={() => setLineItemForm((prev) => ({ ...prev, qty: 0 }))}
      suggestedManufacturer={inferManufacturer(lineItemForm, productIndex, stripMarkersForSearch)}
    />

    <LineItemDetailsPanel
      item={detailItem ? (lineRows.find((x) => x.id === detailItem.id) || detailItem) : null}
      tagToHtml={tagToHtml}
      onClose={() => setDetailItem(null)}
      onEdit={(item) => { setDetailItem(null); editLineItem(item); }}
      canNotes={!isCopyDraft}
      onNotes={(item) => { setDetailItem(null); openNotesModal(item); }}
    />
  </section>
    );
  }



//   function CrudTable({ type }) {

//     const config = {
//       products: {
//         title: "Products",
//         search: productSearch,
//         setSearch: setProductSearch,
//         refresh: () => fetchProducts(productSearch),
//         endpoint: "products",
//         form: productForm,
//         setForm: setProductForm,
//         empty: emptyProduct,
//         editingId: editingProductId,
//         setEditingId: setEditingProductId,
//         rows: products,
//         fields: ["name", "category", "type", "series", "model", "part_number", "description", "notes", "tag", "list_price", "multiplier", "surcharge", "vendor", "manufacturer", ],
//       },
//       notes: {
//         title: "Notes Library",
//         search: noteSearch,
//         setSearch: setNoteSearch,
//         refresh: () => fetchNotes(noteSearch),
//         endpoint: "notes-library",
//         form: noteForm,
//         setForm: setNoteForm,
//         empty: emptyNote,
//         editingId: editingNoteId,
//         setEditingId: setEditingNoteId,
//         rows: notes,
//         fields: ["item", "type", "category", "series", "model", "note_type", "text", "sort_order"],
//       },
//       companies: {
//         title: "Companies",
//         search: companySearch,
//         setSearch: setCompanySearch,
//         refresh: () => fetchCompanies(companySearch),
//         endpoint: "companies",
//         form: companyForm,
//         setForm: setCompanyForm,
//         empty: emptyCompany,
//         editingId: editingCompanyId,
//         setEditingId: setEditingCompanyId,
//         rows: companies,
//         fields: ["name", "type", "city", "state", "website", "notes", "address1", "address2", "zipcode", "account_number", "payment_terms", ],
//       },
//       contacts: {
//         title: "Contacts",
//         search: contactSearch,
//         setSearch: setContactSearch,
//         refresh: () => fetchContacts(contactSearch),
//         endpoint: "contacts",
//         form: contactForm,
//         setForm: setContactForm,
//         empty: emptyContact,
//         editingId: editingContactId,
//         setEditingId: setEditingContactId,
//         rows: contacts,
//         fields: [
//   "company_id",
//   "first_name",
//   "last_name",
//   "role",
//   "email",
//   "notes",
//   "tel",
//   "mobile",
// ],
// displayFields: [
//   "company_id",
//   "company_name",
//   "first_name",
//   "last_name",
//   "role",
//   "email",
//   "notes",
//   "tel",
//   "mobile",
// ],
//       },
//     }[type];

//     return (
//       <section className="screen">
//         <div className="toolbar">
//           <input placeholder={`Search ${config.title}`} value={config.search} onChange={(e) => config.setSearch(e.target.value)} />
//           <button className="btn primary" onClick={config.refresh}>Search</button>
          <button
            className="btn secondary"
            type="button"
            onClick={() => {
              config.setSearch("");
              if (type === "products") fetchProducts("");
              else if (type === "notes") {
                setNoteFilters(emptyNoteFilters);
                setProductFilterOpen("");
                fetchNotes("");
              }
              else if (type === "companies") fetchCompanies("");
              else fetchContacts("");
            }}
          >
            Clear
          </button>
//         </div>

//         <form className="card form-grid" onSubmit={(e) => saveCrud(e, config.endpoint, config.form, config.editingId, () => config.setForm(config.empty), config.refresh, config.setEditingId)}>
//           <h3>{config.editingId ? `Edit ${config.title}` : `Add ${config.title}`}</h3>
//           {type === "contacts" && (
//             <select name="company_id" value={config.form.company_id} onChange={updateForm(config.setForm)}>
//               <option value="">Select Company</option>
//               {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
//             </select>
//           )}
//           {config.fields.filter((f) => !(type === "contacts" && f === "company_id")).map((field) => {
//     const isLongField =
//       field === "description" || field === "notes" || field === "text";

//     const useProductLookup =
//       type === "products" &&
//       [
//         "name",
//         "tag",
//         "vendor",
//         "manufacturer",
//         "category",
//         "type",
//         "series",
//         "model",
//         "part_number",
//       ].includes(field);

//       const useCompanyLookup =
//   type === "companies" &&
//   ["name", "city"].includes(field);

//   if (type === "companies" && field === "state") {
//   return (
//     <select
//       key={field}
//       name={field}
//       value={config.form[field] || ""}
//       onChange={updateForm(config.setForm)}
//     >
//       <option value="">Select State</option>

//       <option value="AL">AL</option>
//       <option value="AK">AK</option>
//       <option value="AZ">AZ</option>
//       <option value="AR">AR</option>
//       <option value="CA">CA</option>
//       <option value="CO">CO</option>
//       <option value="CT">CT</option>
//       <option value="DE">DE</option>
//       <option value="FL">FL</option>
//       <option value="GA">GA</option>
//       <option value="HI">HI</option>
//       <option value="ID">ID</option>
//       <option value="IL">IL</option>
//       <option value="IN">IN</option>
//       <option value="IA">IA</option>
//       <option value="KS">KS</option>
//       <option value="KY">KY</option>
//       <option value="LA">LA</option>
//       <option value="ME">ME</option>
//       <option value="MD">MD</option>
//       <option value="MA">MA</option>
//       <option value="MI">MI</option>
//       <option value="MN">MN</option>
//       <option value="MS">MS</option>
//       <option value="MO">MO</option>
//       <option value="MT">MT</option>
//       <option value="NE">NE</option>
//       <option value="NV">NV</option>
//       <option value="NH">NH</option>
//       <option value="NJ">NJ</option>
//       <option value="NM">NM</option>
//       <option value="NY">NY</option>
//       <option value="NC">NC</option>
//       <option value="ND">ND</option>
//       <option value="OH">OH</option>
//       <option value="OK">OK</option>
//       <option value="OR">OR</option>
//       <option value="PA">PA</option>
//       <option value="RI">RI</option>
//       <option value="SC">SC</option>
//       <option value="SD">SD</option>
//       <option value="TN">TN</option>
//       <option value="TX">TX</option>
//       <option value="UT">UT</option>
//       <option value="VT">VT</option>
//       <option value="VA">VA</option>
//       <option value="WA">WA</option>
//       <option value="WV">WV</option>
//       <option value="WI">WI</option>
//       <option value="WY">WY</option>
//     </select>
//   );
// }

// const useNoteLookup =
//   type === "notes" &&
//   ["item", "type", "category", "series", "model"].includes(field);

//   const noteLinkFields = ["type", "category", "series", "model"];

// const activeNoteLinkField =
//   type === "notes"
//     ? noteLinkFields.find(
//         (f) => String(config.form[f] || "").trim()
//       )
//     : null;

// const isDisabledNoteLinkField =
//   type === "notes" &&
//   noteLinkFields.includes(field) &&
//   activeNoteLinkField &&
//   activeNoteLinkField !== field;
  

//     const placeholder =
//       type === "products" || type === "notes"
//         ? ({
//             name: "Product Name e.g. Non-Condensing Hydronic Heating Boiler",
//             category: "Category e.g. Boiler, Pump, Tank, Startup, Notes, Freight, Adders, Parts",
//             type: "Type e.g. Condensing, End Suction, Storage Tank",
//           }[field] || field)
//         : field;

//     if (isLongField) {
//       return (
//         <textarea
//           key={field}
//           name={field}
//           placeholder={placeholder}
//           value={config.form[field] || ""}
//           onChange={updateForm(config.setForm)}
//         />
//       );
//     }

//     if (field === "note_type") {
//       return (
//         <select
//           key={field}
//           name={field}
//           value={config.form[field] || "standard"}
//           onChange={updateForm(config.setForm)}
//         >
//           <option value="standard">standard</option>
//           <option value="additional">additional</option>
//           <option value="exception">exception</option>
//           <option value="internal">internal</option>
//         </select>
//       );
//     }

//     if (type === "companies" && field === "type") {
//   return (
//     <select
//       key={field}
//       name={field}
//       value={config.form[field] || ""}
//       onChange={updateForm(config.setForm)}
//     >
//       <option value="">Select Type</option>
//       <option value="vendor">vendor</option>
//       <option value="contractor">contractor</option>
//       <option value="wholesaler">wholesaler</option>
//       <option value="end-user">end-user</option>
//     </select>
//   );
// }

// if (useCompanyLookup) {
//   const suggestions = uniqueCompanyValues(field, config.form[field]);

//   return (
//     <div key={field} className="lookup-field">
//       <input
//         name={field}
//         placeholder={placeholder}
//         value={config.form[field] || ""}
//         onChange={(e) => {
//   setActiveLookupField(`companies-${field}`);
//   updateForm(config.setForm)(e);
// }}
//       />

//       {activeLookupField === `companies-${field}` && suggestions.length > 0 && (
//         <div className="lookup-results">
//           {suggestions.map((value) => (
//             <button
//               type="button"
//               key={value}
//               className="lookup-option"
//  onClick={() => {
//   config.setForm((prev) => ({
//     ...prev,
//     [field]: value,
//   }));
//   setActiveLookupField(null);
// }}
//             >
//               <strong>{value}</strong>
//             </button>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// }

// if (useNoteLookup) {
//   const suggestions = uniqueNoteValues(field, config.form[field]);

//   return (
//     <div key={field} className="lookup-field">
// <input
//   name={field}
//   placeholder={placeholder}
//   value={config.form[field] || ""}
//   disabled={isDisabledNoteLinkField}
//   title={
//     isDisabledNoteLinkField
//       ? "Only one filter may be used between Type, Category, Series, and Model."
//       : ""
//   }
//   onChange={(e) => {
//   setActiveLookupField(`notes-${field}`);
//   updateForm(config.setForm)(e);
// }}
// />

//       {activeLookupField === `notes-${field}` && suggestions.length > 0 && (
//         <div className="lookup-results">
//           {suggestions.map((value) => (
//             <button
//               type="button"
//               key={value}
//               className="lookup-option"
//     onClick={() => {
//   config.setForm((prev) => ({
//     ...prev,
//     [field]: value,
//   }));
//   setActiveLookupField(null);
// }}
//             >
//               <strong>{value}</strong>
//             </button>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// }

// if (useProductLookup) {
//   const suggestions = uniqueProductValues(field, config.form[field]);

//   return (
//     <div key={field} className="lookup-field">
//       <input
//         name={field}
//         placeholder={placeholder}
//         value={config.form[field] || ""}
//         onChange={(e) => {
//   setActiveLookupField(`products-${field}`);
//   updateForm(config.setForm)(e);
// }}
//       />

//       {activeLookupField === `products-${field}` && suggestions.length > 0 && (
//         <div className="lookup-results">
//           {suggestions.map((value) => (
//             <button
//               type="button"
//               key={value}
//               className="lookup-option"
// onClick={() => {
//   config.setForm((prev) => ({
//     ...prev,
//     [field]: value,
//   }));
//   setActiveLookupField(null);
// }}
//             >
//               <strong>{value}</strong>
//             </button>
//           ))}
//         </div>
//       )}
//     </div>
//   );
// }

// return (
// <input
//   key={field}
//   name={field}
//   placeholder={placeholder}
//   value={config.form[field] || ""}
//   disabled={isDisabledNoteLinkField}
//   title={
//     isDisabledNoteLinkField
//       ? "Only one filter may be used between Type, Category, Series, and Model."
//       : ""
//   }
//   onChange={updateForm(config.setForm)}
// />
// );



//     if (useProductLookup) {
//       const suggestions = uniqueProductValues(field, config.form[field]);

//       return (
//         <div key={field} className="lookup-field">
//           <input
//             name={field}
//             placeholder={placeholder}
//             value={config.form[field] || ""}
//             onChange={updateForm(config.setForm)}
//           />

//           {suggestions.length > 0 && (
//             <div className="lookup-results">
//               {suggestions.map((value) => (
//                 <button
//                   type="button"
//                   key={value}
//                   className="lookup-option"
//                   onClick={() =>
//                     config.setForm((prev) => ({
//                       ...prev,
//                       [field]: value,
//                     }))
//                   }
//                 >
//                   <strong>{value}</strong>
//                 </button>
//               ))}
//             </div>
//           )}
//         </div>
//       );
//     }

//     return (
//       <input
//         key={field}
//         name={field}
//         placeholder={placeholder}
//         value={config.form[field] || ""}
//         onChange={updateForm(config.setForm)}
//       />
//     );
//   })}
//           <button className="btn primary">{config.editingId ? "Update" : "Add"}</button>
//           <button
//   type="button"
//   className="btn secondary"
//   onClick={() => {
//     config.setEditingId(null);
//     config.setForm(config.empty);
//   }}
// >
//   Cancel
// </button>
//         </form>

//         <div className="card table-wrap">
//           <table className="data-table">
//             <thead>
//               {/* <tr>{config.fields.slice(0, 8).map((f) => <th key={f}>{f}</th>)}<th>Actions</th></tr> */}
//               <tr>{(config.displayFields || config.fields).slice(0, type === "products" ? 12 : 8).map((f) => <th key={f} style={f === "notes" ? { minWidth: 240 } : undefined}>{f === "list_price" ? "list" : f === "net_cost" ? "net" : f}</th>)}<th>Actions</th></tr>

//             </thead>
 
//             <tbody>
//   {config.rows.map((row) => (
//     <tr key={row.id}>
//       {(config.displayFields || config.fields).slice(0, 8).map((f) => (
//         <td key={f}>{String(row[f] ?? "")}</td>
//       ))}
//       <td>
//         <button
//           className="btn edit"
//           onClick={() => {
//             config.setEditingId(row.id);
//             config.setForm({ ...config.empty, ...row });
//           }}
//         >
//           Edit
//         </button>
//         <button
//           className="btn delete"
//           onClick={() =>
//             deleteCrud(config.endpoint, row.id, config.refresh)
//           }
//         >
//           Delete
//         </button>
//       </td>
//     </tr>
//   ))}
// </tbody>
//           </table>
//         </div>
//       </section>
//     );
//   }

  function CrudTable({ type }) {

    const config = {
      products: {
        title: "Products",
        search: productSearch,
        setSearch: setProductSearch,
        refresh: () => fetchProducts(productSearch, productFilters),
        endpoint: "products",
        form: productForm,
        setForm: setProductForm,
        empty: emptyProduct,
        editingId: editingProductId,
        setEditingId: setEditingProductId,
        rows: products,
        fields: ["name", "category", "type", "series", "model", "part_number", "description", "notes", "tag", "list_price", "multiplier", "surcharge", "vendor", "manufacturer", ],
        displayFields: ["name", "tag", "category", "type", "series", "model", "part_number", "description", "list_price", "multiplier", "net_cost", "notes", "vendor"],
      },
      notes: {
        title: "Notes Library",
        search: noteSearch,
        setSearch: setNoteSearch,
        refresh: () => fetchNotes(noteSearch),
        endpoint: "notes-library",
        form: noteForm,
        setForm: setNoteForm,
        empty: emptyNote,
        editingId: editingNoteId,
        setEditingId: setEditingNoteId,
        rows: notes,
        fields: ["item", "type", "category", "series", "model", "note_type", "text", "sort_order"],
      },
      companies: {
        title: "Companies",
        search: companySearch,
        setSearch: setCompanySearch,
        refresh: () => fetchCompanies(companySearch),
        endpoint: "companies",
        form: companyForm,
        setForm: setCompanyForm,
        empty: emptyCompany,
        editingId: editingCompanyId,
        setEditingId: setEditingCompanyId,
        rows: companies,
        fields: ["name", "type", "city", "state", "website", "notes", "address1", "address2", "zipcode", "account_number", "payment_terms", ],
      },
      contacts: {
        title: "Contacts",
        search: contactSearch,
        setSearch: setContactSearch,
        refresh: () => fetchContacts(contactSearch),
        endpoint: "contacts",
        form: contactForm,
        setForm: setContactForm,
        empty: emptyContact,
        editingId: editingContactId,
        setEditingId: setEditingContactId,
        rows: contacts,
        fields: [
  "company_id",
  "first_name",
  "last_name",
  "role",
  "email",
  "notes",
  "tel",
  "mobile",
],
displayFields: [
  "company_id",
  "company_name",
  "first_name",
  "last_name",
  "role",
  "email",
  "notes",
  "tel",
  "mobile",
],
      },
    }[type];

    // Search + column filters (products and notes filter in real time, client side)
    const hlTerm = String(config.search || "").trim();
    const liveQuery = hlTerm.toLowerCase();
    const filterKeys = type === "products"
      ? ["category", "type", "series", "model", "vendor"]
      : type === "notes"
        ? ["item", "type", "category", "series", "model", "note_type"]
        : null;
    const activeFilters = type === "products" ? productFilters : type === "notes" ? noteFilters : null;
    const setActiveFilters = type === "products" ? setProductFilters : setNoteFilters;
    const clearedFilters = type === "products"
      ? { category: "", type: "", series: "", model: "", vendor: "" }
      : emptyNoteFilters;
    const filterOptions = type === "products" ? productFilterOptions : noteFilterOptions;
    const searchKeys = type === "products"
      ? ["name", "part_number", "model", "description", "notes"]
      : ["item", "type", "category", "series", "model", "text", "note_type"];
    const visibleRows = filterKeys
      ? config.rows.filter((row) => {
          const filtersOk = filterKeys.every((key) => {
            return !activeFilters[key] || String(row[key] || "").toLowerCase() === activeFilters[key].toLowerCase();
          });
          if (!filtersOk) return false;
          if (!liveQuery) return true;
          return searchKeys.some((key) => {
            const raw = String(row[key] || "").toLowerCase();
            return raw.includes(liveQuery) || stripMarkersForSearch(raw).replace(/##/g, "").replace(/\s*\n\s*/g, " ").includes(liveQuery);
          });
        })
      : config.rows;
    const columns = (config.displayFields || config.fields).slice(0, type === "products" ? 13 : 8);
    const totalItems = visibleRows.length;
    const totalPages = Math.ceil(totalItems / crudPageSize) || 1;
    // Never render past the last page (e.g. searching while on a later page).
    const safeCrudPage = Math.min(Math.max(1, crudPage), totalPages);
    const pagedRows = visibleRows.slice(
      (safeCrudPage - 1) * crudPageSize,
      safeCrudPage * crudPageSize
    );

    return (
      <section className="screen">
        <div className="toolbar" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "nowrap" }}>
          <input
            placeholder={
              type === "products"
                ? "Search name, part number, model, description, or notes"
                : type === "notes"
                  ? "Search item, type, category, series, model, or note text"
                  : type === "companies"
                    ? "Search company name, type, or city"
                    : "Search name, email, role, or company"
            }
            value={config.search}
            onChange={(e) => { config.setSearch(e.target.value); setCrudPage(1); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setCrudPage(1); config.refresh(); } }}
            style={{ flex: 1 }}
          />
          <button className="btn primary" type="button" onClick={() => { setCrudPage(1); config.refresh(); }} style={{ width: "auto", flex: "0 0 auto" }}>Search</button>
          <button
            className="btn secondary"
            type="button"
            style={{ width: "auto", flex: "0 0 auto" }}
            onClick={() => {
              config.setSearch("");
              setCrudPage(1);
              if (type === "products") {
                const cleared = { category: "", type: "", series: "", model: "", vendor: "" };
                setProductFilters(cleared);
                setProductFilterOpen("");
                fetchProducts("", cleared);
              }
              else if (type === "notes") fetchNotes("");
              else if (type === "companies") fetchCompanies("");
              else fetchContacts("");
            }}
          >
            Clear
          </button>
        </div>

        {type === "products" ? (
          <>
            <div className="qx-crud-actions">
              <h3>Products</h3>
              <button
                type="button"
                className="li-btn li-btn-green"
                onClick={() => {
                  setEditingProductId(null);
                  setProductForm(emptyProduct);
                  setProductModalOpen(true);
                }}
              >
                + Add Product
              </button>
            </div>
            <ProductModal
              open={productModalOpen}
              mode={editingProductId ? "edit" : "add"}
              form={productForm}
              setForm={setProductForm}
              options={productSuggestOptions}
              busy={productSaving}
              onCancel={() => {
                setProductModalOpen(false);
                setEditingProductId(null);
                setProductForm(emptyProduct);
              }}
              onSave={saveProduct}
            />
          </>
        ) : (
        <form className="card form-grid" onSubmit={(e) => saveCrud(e, config.endpoint, config.form, config.editingId, () => config.setForm(config.empty), config.refresh, config.setEditingId)}>
          <h3>{config.editingId ? `Edit ${config.title}` : `Add ${config.title}`}</h3>
          {type === "contacts" && (
            <select name="company_id" value={config.form.company_id} onChange={updateForm(config.setForm)}>
              <option value="">Select Company</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          {config.fields.filter((f) => !(type === "contacts" && f === "company_id")).map((field) => {
    const isLongField =
      field === "description" || field === "notes" || field === "text";

    const useProductLookup =
      type === "products" &&
      [
        "name",
        "tag",
        "vendor",
        "manufacturer",
        "category",
        "type",
        "series",
        "model",
        "part_number",
      ].includes(field);

      const useCompanyLookup =
  type === "companies" &&
  ["name", "city"].includes(field);

  if (type === "companies" && field === "state") {
  return (
    <select
      key={field}
      name={field}
      value={config.form[field] || ""}
      onChange={updateForm(config.setForm)}
    >
      <option value="">Select State</option>

      <option value="AL">AL</option>
      <option value="AK">AK</option>
      <option value="AZ">AZ</option>
      <option value="AR">AR</option>
      <option value="CA">CA</option>
      <option value="CO">CO</option>
      <option value="CT">CT</option>
      <option value="DE">DE</option>
      <option value="FL">FL</option>
      <option value="GA">GA</option>
      <option value="HI">HI</option>
      <option value="ID">ID</option>
      <option value="IL">IL</option>
      <option value="IN">IN</option>
      <option value="IA">IA</option>
      <option value="KS">KS</option>
      <option value="KY">KY</option>
      <option value="LA">LA</option>
      <option value="ME">ME</option>
      <option value="MD">MD</option>
      <option value="MA">MA</option>
      <option value="MI">MI</option>
      <option value="MN">MN</option>
      <option value="MS">MS</option>
      <option value="MO">MO</option>
      <option value="MT">MT</option>
      <option value="NE">NE</option>
      <option value="NV">NV</option>
      <option value="NH">NH</option>
      <option value="NJ">NJ</option>
      <option value="NM">NM</option>
      <option value="NY">NY</option>
      <option value="NC">NC</option>
      <option value="ND">ND</option>
      <option value="OH">OH</option>
      <option value="OK">OK</option>
      <option value="OR">OR</option>
      <option value="PA">PA</option>
      <option value="RI">RI</option>
      <option value="SC">SC</option>
      <option value="SD">SD</option>
      <option value="TN">TN</option>
      <option value="TX">TX</option>
      <option value="UT">UT</option>
      <option value="VT">VT</option>
      <option value="VA">VA</option>
      <option value="WA">WA</option>
      <option value="WV">WV</option>
      <option value="WI">WI</option>
      <option value="WY">WY</option>
    </select>
  );
}

const useNoteLookup =
  type === "notes" &&
  ["item", "type", "category", "series", "model"].includes(field);

  const noteLinkFields = ["type", "category", "series", "model"];

const activeNoteLinkField =
  type === "notes"
    ? noteLinkFields.find(
        (f) => String(config.form[f] || "").trim()
      )
    : null;

const isDisabledNoteLinkField =
  type === "notes" &&
  noteLinkFields.includes(field) &&
  activeNoteLinkField &&
  activeNoteLinkField !== field;
  

    const placeholder =
      type === "products" || type === "notes"
        ? ({
            name: "Product Name e.g. Non-Condensing Hydronic Heating Boiler",
            category: "Category e.g. Boiler, Pump, Tank, Startup, Notes, Freight, Adders, Parts",
            type: "Type e.g. Condensing, End Suction, Storage Tank",
          }[field] || field)
        : field;

    if (isLongField && type === "notes" && field === "text") {
      return (
        <div key={field} className="qx-note-editor">
          <RichTextEditor
            variant="notes"
            value={config.form.text || ""}
            onChange={(text) => config.setForm((f) => ({ ...f, text }))}
            placeholder="Note text"
            ariaLabel="Note text"
            minHeight={90}
          />
        </div>
      );
    }

    if (isLongField && type === "companies" && field === "notes") {
      return (
        <div key={field} className="qx-note-editor">
          <RichTextEditor
            variant="notes"
            value={config.form.notes || ""}
            onChange={(notes) => config.setForm((f) => ({ ...f, notes }))}
            placeholder="Company notes"
            ariaLabel="Company notes"
            minHeight={90}
          />
        </div>
      );
    }

    if (isLongField) {
      return (
        <textarea
          key={field}
          name={field}
          placeholder={placeholder}
          value={config.form[field] || ""}
          onChange={updateForm(config.setForm)}
        />
      );
    }

    if (field === "note_type") {
      return (
        <select
          key={field}
          name={field}
          value={config.form[field] || "standard"}
          onChange={updateForm(config.setForm)}
        >
          <option value="standard">standard</option>
          <option value="additional">additional</option>
          <option value="exception">exception</option>
          <option value="internal">internal</option>
        </select>
      );
    }

    if (type === "companies" && field === "type") {
  return (
    <select
      key={field}
      name={field}
      value={config.form[field] || ""}
      onChange={updateForm(config.setForm)}
    >
      <option value="">Select Type</option>
      <option value="vendor">vendor</option>
      <option value="contractor">contractor</option>
      <option value="wholesaler">wholesaler</option>
      <option value="end-user">end-user</option>
    </select>
  );
}

if (useCompanyLookup) {
  const suggestions = uniqueCompanyValues(field, config.form[field]);

  return (
    <div key={field} className="lookup-field">
      <input
        name={field}
        placeholder={placeholder}
        value={config.form[field] || ""}
        onChange={(e) => {
  setActiveLookupField(`companies-${field}`);
  updateForm(config.setForm)(e);
}}
      />

      {activeLookupField === `companies-${field}` && suggestions.length > 0 && (
        <div className="lookup-results">
          {suggestions.map((value) => (
            <button
              type="button"
              key={value}
              className="lookup-option"
 onClick={() => {
  config.setForm((prev) => ({
    ...prev,
    [field]: value,
  }));
  setActiveLookupField(null);
}}
            >
              <strong><Hl text={value} term={config.form[field]} /></strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

if (useNoteLookup) {
  const suggestions = uniqueNoteValues(field, config.form[field]);

  return (
    <div key={field} className="lookup-field">
<input
  name={field}
  placeholder={placeholder}
  value={config.form[field] || ""}
  disabled={isDisabledNoteLinkField}
  title={
    isDisabledNoteLinkField
      ? "Only one filter may be used between Type, Category, Series, and Model."
      : ""
  }
  onChange={(e) => {
  setActiveLookupField(`notes-${field}`);
  updateForm(config.setForm)(e);
}}
/>

      {activeLookupField === `notes-${field}` && suggestions.length > 0 && (
        <div className="lookup-results">
          {suggestions.map((value) => (
            <button
              type="button"
              key={value}
              className="lookup-option"
    onClick={() => {
  config.setForm((prev) => ({
    ...prev,
    [field]: value,
  }));
  setActiveLookupField(null);
}}
            >
              <strong><Hl text={value} term={config.form[field]} /></strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

if (useProductLookup) {
  const suggestions = uniqueProductValues(field, config.form[field]);

  return (
    <div key={field} className="lookup-field">
      <input
        name={field}
        placeholder={placeholder}
        value={config.form[field] || ""}
        onChange={(e) => {
  setActiveLookupField(`products-${field}`);
  updateForm(config.setForm)(e);
}}
      />

      {activeLookupField === `products-${field}` && suggestions.length > 0 && (
        <div className="lookup-results">
          {suggestions.map((value) => (
            <button
              type="button"
              key={value}
              className="lookup-option"
onClick={() => {
  config.setForm((prev) => ({
    ...prev,
    [field]: value,
  }));
  setActiveLookupField(null);
}}
            >
              <strong><Hl text={value} term={config.form[field]} /></strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

return (
<input
  key={field}
  name={field}
  placeholder={placeholder}
  value={config.form[field] || ""}
  disabled={isDisabledNoteLinkField}
  title={
    isDisabledNoteLinkField
      ? "Only one filter may be used between Type, Category, Series, and Model."
      : ""
  }
  onChange={updateForm(config.setForm)}
/>
);
          })}
          <button className="btn primary">{config.editingId ? "Update" : "Add"}</button>
          <button
  type="button"
  className="btn secondary"
  onClick={() => {
    config.setEditingId(null);
    config.setForm(config.empty);
  }}
>
  Cancel
</button>
        </form>
        )}

        <div className="card table-wrap">
          {activeFilters && Object.values(activeFilters).some(Boolean) && (
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, padding: "8px 10px 0" }}>
              <span style={{ color: "#475569", fontSize: 12 }}>
                {Object.entries(activeFilters).filter(([, value]) => value).map(([key, value]) => `${key === "note_type" ? "note type" : key}: ${value}`).join(" · ")}
              </span>
              <button
                type="button"
                className="btn secondary"
                style={{ width: "auto", padding: "4px 10px" }}
                onClick={() => {
                  setActiveFilters(clearedFilters);
                  setProductFilterOpen("");
                  setCrudPage(1);
                }}
              >
                Clear filter
              </button>
            </div>
          )}
          <table className="data-table">
            <thead>
              <tr>{columns.map((f) => {
                const label = f === "list_price" ? "list" : f === "net_cost" ? "net" : f === "note_type" ? "note type" : f;
                const canFilter = !!filterKeys && filterKeys.includes(f);
                return (
                  <th key={f} style={{ width: f === "notes" ? 160 : f === "description" ? 220 : f === "text" ? 320 : undefined }}>
                    {canFilter ? (
                      <div ref={productFilterOpen === f ? productFilterRef : null} style={{ position: "relative" }}>
                        <button
                          type="button"
                          aria-haspopup="listbox"
                          aria-expanded={productFilterOpen === f}
                          onClick={() => {
                            setProductFilterQuery("");
                            setProductFilterOpen((open) => open === f ? "" : f);
                          }}
                          style={{ border: 0, background: "transparent", fontWeight: 700, cursor: "pointer", color: activeFilters[f] ? "#1d4ed8" : "inherit" }}
                        >
                          {label}{activeFilters[f] ? `: ${activeFilters[f]}` : " ▾"}
                        </button>
                        {productFilterOpen === f && (
                          <div style={{ position: "absolute", zIndex: 20, left: 0, top: "100%", minWidth: 200, background: "#fff", border: "1px solid #cbd5e1", borderRadius: 6, boxShadow: "0 8px 18px rgba(0,0,0,.12)" }}>
                            <input
                              autoFocus
                              placeholder={`Type ${label}`}
                              value={productFilterQuery}
                              onChange={(e) => setProductFilterQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  setProductFilterOpen("");
                                  setProductFilterQuery("");
                                }
                                if (e.key === "Enter") {
                                  const match = (filterOptions[f] || []).find((value) => value.toLowerCase().includes(productFilterQuery.trim().toLowerCase()));
                                  if (!match) return;
                                  setActiveFilters({ ...activeFilters, [f]: match });
                                  setProductFilterOpen("");
                                  setProductFilterQuery("");
                                  setCrudPage(1);
                                }
                              }}
                              style={{ width: "100%", boxSizing: "border-box", border: 0, borderBottom: "1px solid #e5e7eb", padding: "6px 8px" }}
                            />
                            <div style={{ maxHeight: 180, overflowY: "auto" }}>
                              <button type="button" style={{ display: "block", width: "100%", textAlign: "left", border: 0, background: "#fff", padding: "6px 8px" }} onClick={() => {
                                setActiveFilters({ ...activeFilters, [f]: "" });
                                setProductFilterOpen("");
                                setProductFilterQuery("");
                                setCrudPage(1);
                              }}>All</button>
                              {(filterOptions[f] || []).filter((value) => value.toLowerCase().includes(productFilterQuery.trim().toLowerCase())).map((value) => (
                                <button type="button" key={value} style={{ display: "block", width: "100%", textAlign: "left", border: 0, borderTop: "1px solid #eef1f4", background: activeFilters[f] === value ? "#eef4fb" : "#fff", padding: "6px 8px" }} onClick={() => {
                                  setActiveFilters({ ...activeFilters, [f]: value });
                                  setProductFilterOpen("");
                                  setProductFilterQuery("");
                                  setCrudPage(1);
                                }}><Hl text={value} term={productFilterQuery} /></button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : label}
                  </th>
                );
              })}<th>Actions</th></tr>
            </thead>
            <tbody>
  {pagedRows.length === 0 && (
    <tr><td colSpan={columns.length + 1} style={{ textAlign: "center", color: "#64748b", padding: 18 }}>No matching records.</td></tr>
  )}
  {pagedRows.map((row) => (
    <tr key={row.id}>
      {columns.map((f) => (
        <td key={f} style={f === "tag" ? { minWidth: 120, maxWidth: 180, whiteSpace: "normal" } : f === "notes" ? { width: 160, maxWidth: 180, whiteSpace: "normal" } : (f === "description" || f === "text") ? { maxWidth: f === "text" ? 360 : 240, whiteSpace: "normal" } : undefined}>{
          f === "net_cost"
            ? (Number(row.list_price || 0) * (1 + Number(row.surcharge || 0)) * Number(row.multiplier || 1)).toFixed(2)
            : f === "list_price"
              ? Number(row[f] || 0).toFixed(2)
              : f === "tag"
                ? <RichTag value={row.tag || ""} term={hlTerm} className="qx-cell-tag" />
              : (f === "description" || (type === "notes" && f === "text") || (type === "products" && f === "notes") || (type === "companies" && f === "notes"))
                ? <RichHl value={f === "description" ? displayLeadBold(row[f]) : row[f]} term={hlTerm} className="qx-cell-rich" />
                : <Hl text={row[f] ?? ""} term={hlTerm} />
        }</td>
      ))}
      <td>
        <button
          className="btn edit"
          onClick={() => {
            config.setEditingId(row.id);
            config.setForm({
              ...config.empty,
              ...row,
              ...(type === "products"
                ? { description: reconcileLeadBold(row.description || "", "", "open") }
                : {}),
            });
            if (type === "products") setProductModalOpen(true);
          }}
        >
          Edit
        </button>
        <button
          className="btn delete"
          onClick={() =>
            deleteCrud(config.endpoint, row.id, config.refresh)
          }
        >
          Delete
        </button>
      </td>
    </tr>
  ))}
</tbody>
          </table>

          {totalPages > 1 && (
            <div className="pagination">
              <button className="btn secondary" disabled={safeCrudPage === 1} onClick={() => setCrudPage(Math.max(1, safeCrudPage-1))}>Previous</button>
              <span>Page {safeCrudPage} of {totalPages}</span>
              <button className="btn secondary" disabled={safeCrudPage === totalPages} onClick={() => setCrudPage(Math.min(totalPages, safeCrudPage+1))}>Next</button>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="container">
      <header className="app-header">
        <h2>HTE Quotes</h2>
        <nav>
          <NavLink to="/">Quote Form</NavLink>
          <NavLink to="/dashboard">Quote Dashboard</NavLink>
          <NavLink to="/companies">Companies</NavLink>
          <NavLink to="/contacts">Contacts</NavLink>
          <NavLink to="/products">Products</NavLink>
          <NavLink to="/notes">Notes Library</NavLink>
          <button
  type="button"
  className="btn secondary"
  onClick={logout}
>
  Logout
</button>
        </nav>
      </header>

<Routes>
  <Route path="/" element={Builder()} />
  <Route path="/dashboard" element={Dashboard()} />

  <Route path="/companies" element={CrudTable({ type: "companies" })} />
  <Route path="/contacts" element={CrudTable({ type: "contacts" })} />
  <Route path="/products" element={CrudTable({ type: "products" })} />
  <Route path="/notes" element={CrudTable({ type: "notes" })} />
</Routes>

      {noteModalOpen && (
  <div className="modal-backdrop">
    <div className="modal">
      <div className="modal-head">
        <h3>Line Item Notes</h3>
        <button
          type="button"
          className="btn secondary"
          onClick={() => setNoteModalOpen(false)}
        >
          Close
        </button>
      </div>

      <input
        placeholder="Search notes..."
        value={noteModalSearch}
        onChange={(e) => setNoteModalSearch(e.target.value)}
        style={{ width: "100%", marginBottom: "12px" }}
      />

      {["standard", "additional", "exception", "internal"].map((type) => {
        const filteredNotes = noteDrafts.filter((n) => {
          const search = noteModalSearch.toLowerCase();

          const matchesType = (n.note_type || "standard") === type;

          const matchesSearch =
            !search ||
            String(n.text || "").toLowerCase().includes(search) ||
            String(n.category || "").toLowerCase().includes(search) ||
            String(n.label || "").toLowerCase().includes(search) ||
            String(n.item || "").toLowerCase().includes(search) ||
            String(n.series || "").toLowerCase().includes(search) ||
            String(n.model || "").toLowerCase().includes(search);

          return matchesType && matchesSearch;
        });

        return (
          <div key={type} className="note-column">
            <h4>{type.toUpperCase()}</h4>

            {filteredNotes.length === 0 && (
              <p className="muted">No notes found.</p>
            )}

            {filteredNotes.map((n) => {
              const globalIndex = noteDrafts.indexOf(n);

              return (
                <div key={`${type}-${globalIndex}`} className="note-row">
                  <input
                    type="checkbox"
                    checked={!!n.is_selected}
                    onChange={(e) => {
                      const copy = [...noteDrafts];
                      copy[globalIndex] = {
                        ...copy[globalIndex],
                        is_selected: e.target.checked,
                      };
                      setNoteDrafts(copy);
                      persistLineItemNotes(noteLineItem?.id, copy);
                    }}
                  />

                  <NoteRichField
                    term={noteModalSearch}
                    value={n.text || ""}
                    onChange={(text) => {
                      setNoteDrafts((prev) => {
                        const copy = [...prev];
                        copy[globalIndex] = { ...copy[globalIndex], text };
                        return copy;
                      });
                    }}
                  />
                </div>
              );
            })}
          </div>
        );
      })}

      <div className="modal-actions">
        <button
          type="button"
          className="btn primary"
          onClick={addNotesToDescription}
        >
          Add These Notes Under Description
        </button>

        <button
          type="button"
          className="btn primary"
          onClick={addNotesAsSeparateLineItem}
        >
          Add These Notes As Separate Line
        </button>
      </div>
    </div>
  </div>
)}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

