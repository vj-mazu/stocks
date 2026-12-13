import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNotification } from '../contexts/NotificationContext';
import { useAuth } from '../contexts/AuthContext';
import ConfirmationModal from '../components/ConfirmationModal';
import { SampleEntryDetailModal } from '../components/SampleEntryDetailModal';

import { API_URL } from '../config/api';
import {
  getDisplayedEntryTypeCode,
  getEntryTypeTextColor,
  getOriginalEntryTypeCode,
  getConvertedEntryTypeCode,
  isConvertedResampleType
} from '../utils/sampleTypeDisplay';

interface SampleEntry {
  id: string;
  entryDate: string;
  brokerName: string;
  variety: string;
  partyName: string;
  location: string;
  bags: number;
  workflowStatus: string;
  entryType?: string;
  originalEntryType?: string;
  packaging?: string;
  serialNo?: number;
  lorryNumber?: string;
  lotAllotment?: {
    id: string;
    allottedToSupervisorId: number;
    allottedBags?: number;
    closedAt?: string | null;
    supervisor: {
      id: number;
      username: string;
    };
    physicalInspections?: {
      id: string;
      inspectionDate: string;
      lorryNumber: string;
      bags: number;
      cutting1: number;
      cutting2: number;
      bend: number;
      reportedBy: {
        username: string;
      };
    }[];
  };
}

interface Supervisor {
  id: number;
  username: string;
  fullName?: string | null;
  staffType?: string | null;
}

const normalizePendingManagerApprovalQueue = (offering: any) => {
  const queue = Array.isArray(offering?.pendingManagerValueApprovalQueue)
    ? offering.pendingManagerValueApprovalQueue
        .filter((item: any) => item && typeof item === 'object' && item.data && typeof item.data === 'object')
        .map((item: any) => ({
          id: item.id || `mgr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          data: item.data || {},
          requestedBy: item.requestedBy ?? null,
          requestedAt: item.requestedAt || null
        }))
    : [];

  if (queue.length > 0) return queue;

  const legacyData = offering?.pendingManagerValueApprovalData;
  if (legacyData && typeof legacyData === 'object' && Object.keys(legacyData).length > 0) {
    return [{
      id: `mgr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      data: legacyData,
      requestedBy: offering?.pendingManagerValueApprovalRequestedBy ?? null,
      requestedAt: offering?.pendingManagerValueApprovalRequestedAt || null
    }];
  }

  return [];
};

const getPendingDisputeRequests = (offering: any) => normalizePendingManagerApprovalQueue(offering).filter((request: any) => {
  const data = request?.data || {};
  return data.disputeBaseRate !== undefined && data.disputeBaseRate !== null && data.disputeBaseRate !== '';
});

const formatDecimal = (val: any) => {
  if (val === undefined || val === null || val === '') return '';
  const num = Number(val);
  return isNaN(num) ? val.toString() : num.toString();
};

// Final Rate 2 missing-value helpers (mirrors LoadingLots/FR1 logic)
const hasPositiveAmount = (value: any) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0;
};
const LF_RATE_TYPES = new Set(['PD_LOOSE', 'MD_LOOSE', 'PD_WB']);
const hasLfForRateType = (value?: string) => LF_RATE_TYPES.has(String(value || '').toUpperCase());
const cleanFr2Int = (val: any) => {
  if (val == null || val === '') return '';
  const num = Number(val);
  return Number.isFinite(num) ? num.toString() : '';
};
const getFr2MissingLabels = (offering: any): string[] => {
  const o = offering || {};
  return [
    !parseFloat(o.finalSute2 ?? '') ? 'Sute' : '',
    !hasPositiveAmount(o.hamali2) ? 'Hamali' : '',
    !parseFloat(o.brokerage2 ?? '') ? 'Brokerage' : '',
    hasLfForRateType(o.baseRateType) && !parseFloat(o.lf2 ?? '') ? 'LF' : '',
    !!o.cdEnabled && !parseFloat(o.cdValue2 ?? '') ? 'CD' : '',
    !!o.bankLoanEnabled && !parseFloat(o.bankLoanValue2 ?? '') ? 'BL' : '',
    !(o.paymentConditionValue2 == null || o.paymentConditionValue2 === '') && !parseInt(o.paymentConditionValue2, 10) ? 'Payment' : ''
  ].filter(Boolean);
};

const handleCuttingInput = (value: string, entryType?: string) => {
  if (entryType === 'RICE_SAMPLE') {
    const cleaned = value.replace(/[^0-9.]/g, '');
    if (cleaned.length > 5) return { raw: cleaned, part1: cleaned, part2: '' };
    return { raw: cleaned, part1: cleaned, part2: '' };
  }

  let clean = value.replace(/[^0-9.×xX]/g, '').replace(/[xX]/g, '×');
  const xCount = (clean.match(/×/g) || []).length;
  if (xCount > 1) {
    const idx = clean.indexOf('×');
    clean = clean.substring(0, idx + 1) + clean.substring(idx + 1).replace(/×/g, '');
  }
  if (clean.length === 1 && !clean.includes('×') && /^\d$/.test(clean)) {
    clean = clean + '×';
  }
  const parts = clean.split('×');
  const first = (parts[0] || '').substring(0, 4);
  const second = (parts[1] || '').substring(0, 4);
  clean = second !== undefined && clean.includes('×') ? `${first}×${second}` : first;
  return { raw: clean, part1: first, part2: second || '' };
};

const handleBendInput = (value: string, entryType?: string) => {
  if (entryType === 'RICE_SAMPLE') {
    const cleaned = value.replace(/[^0-9.]/g, '');
    if (cleaned.length > 5) return { raw: cleaned, part1: cleaned, part2: '' };
    return { raw: cleaned, part1: cleaned, part2: '' };
  }

  let clean = value.replace(/[^0-9.×xX]/g, '').replace(/[xX]/g, '×');
  const xCount = (clean.match(/×/g) || []).length;
  if (xCount > 1) {
    const idx = clean.indexOf('×');
    clean = clean.substring(0, idx + 1) + clean.substring(idx + 1).replace(/×/g, '');
  }
  if (clean.length === 1 && !clean.includes('×') && /^\d$/.test(clean)) {
    clean = clean + '×';
  }
  const parts = clean.split('×');
  const first = (parts[0] || '').substring(0, 4);
  const second = (parts[1] || '').substring(0, 4);
  clean = second !== undefined && clean.includes('×') ? `${first}×${second}` : first;
  return { raw: clean, part1: first, part2: second || '' };
};

interface PreviousInspection {
  id: string;
  inspectionDate: string;
  lorryNumber: string;
  bags: number;
  cutting1: number;
  cutting2: number;
  bend: number;
  bend2?: number;
  reportedBy: {
    username: string;
  };
  lorryTransitDetail?: any;
  netWeight?: number;
  partyNetWeight?: number;
}

interface InspectionProgress {
  totalBags: number;
  inspectedBags: number;
  remainingBags: number;
  progressPercentage: number;
  previousInspections: PreviousInspection[];
}

const getEffectiveDate = (entry: any) => {
  const hasResampleFlow = String(entry?.lotSelectionDecision || '').trim().toUpperCase() === 'FAIL'
    || (Array.isArray(entry?.resampleCollectedTimeline) && entry.resampleCollectedTimeline.length > 0)
    || (Array.isArray(entry?.resampleCollectedHistory) && entry.resampleCollectedHistory.length > 0)
    || Number(entry?.qualityReportAttempts || 0) > 1;
    
  if (hasResampleFlow && Array.isArray(entry?.resampleCollectedTimeline) && entry.resampleCollectedTimeline.length > 0) {
    const lastAssigned = entry.resampleCollectedTimeline[entry.resampleCollectedTimeline.length - 1];
    if (lastAssigned && lastAssigned.date) {
      return new Date(lastAssigned.date);
    }
  }
  if (hasResampleFlow) {
    if (entry?.resampleStartAt) return new Date(entry.resampleStartAt);
    if (entry?.lotSelectionAt) return new Date(entry.lotSelectionAt);
    if (entry?.updatedAt) return new Date(entry.updatedAt);
  }
  return new Date(entry.entryDate);
};

const AllottedSupervisors: React.FC = () => {
  const { showNotification } = useNotification();
  const { user } = useAuth();
  const [entries, setEntries] = useState<SampleEntry[]>([]);
  const [supervisors, setSupervisors] = useState<Supervisor[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSupervisors, setSelectedSupervisors] = useState<{ [key: string]: number }>({});
  const [inspectionProgress, setInspectionProgress] = useState<{ [key: string]: InspectionProgress }>({});
  const [expandedEntries, setExpandedEntries] = useState<{ [key: string]: boolean }>({});
  const [closingEntryId, setClosingEntryId] = useState<string | null>(null);
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [showFR2Prompt, setShowFR2Prompt] = useState(false);
  const [showFR2Form, setShowFR2Form] = useState(false);
  const [fr2Data, setFr2Data] = useState<any>({});
  const [isSavingFR2, setIsSavingFR2] = useState(false);
  const [fr2StandaloneEntryId, setFr2StandaloneEntryId] = useState<string | null>(null);
  const [isCompleteModalOpen, setIsCompleteModalOpen] = useState(false);
  const [completingEntryId, setCompletingEntryId] = useState<string | null>(null);
  const [isResumeModalOpen, setIsResumeModalOpen] = useState(false);
  const [resumingEntryId, setResumingEntryId] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [offeringCache, setOfferingCache] = useState<{ [key: string]: any }>({});
  const [editingInspection, setEditingInspection] = useState<{ entryId: string; inspectionId: string; data: any } | null>(null);
  const [editValuesEntry, setEditValuesEntry] = useState<SampleEntry | null>(null);
  const [editMode, setEditMode] = useState<'dispute' | 'hmlf' | null>(null);
  const [editValuesData, setEditValuesData] = useState<any>({});
  const [isSavingValues, setIsSavingValues] = useState(false);
  const [detailModalEntry, setDetailModalEntry] = useState<SampleEntry | null>(null);
  const [selectedLorryForComparison, setSelectedLorryForComparison] = useState<any>(null);
  const [targetLorryTripId, setTargetLorryTripId] = useState<string | null>(null);

  // Paddy Lorry Freight (LF) Payment modal state
  const [lorryFreightModal, setLorryFreightModal] = useState<{
    isOpen: boolean;
    entry: any | null;
    inspection: any | null;
    freightRate: string;
    freightUnit: 'per_bag' | 'per_qtl';
    wbAmount: string;
    showWb: boolean;
    shortageAmount: string;
    showShortage: boolean;
    lfAdvanceBrk: string;
    showLfAdvance: boolean;
    customAdditions: Array<{ id: string; label: string; amount: string }>;
    customDeductions: Array<{ id: string; label: string; amount: string }>;
    remarks: string;
    loadedDate: string;
    createdDate: string;
    isSaving: boolean;
  }>({
    isOpen: false,
    entry: null,
    inspection: null,
    freightRate: '',
    freightUnit: 'per_bag',
    wbAmount: '0',
    showWb: true,
    shortageAmount: '0',
    showShortage: true,
    lfAdvanceBrk: '0',
    showLfAdvance: true,
    customAdditions: [],
    customDeductions: [],
    remarks: '',
    loadedDate: '',
    createdDate: '',
    isSaving: false
  });

  const handleOpenLorryFreightModal = (entry: any, inspection: any) => {
    const existing = inspection.lorryFreight || {};
    const o = entry.offering || {};
    const rate = existing.freightRate !== undefined && existing.freightRate !== null
      ? String(existing.freightRate)
      : (inspection.linkedPattiRate?.lfRate ?? inspection.revisedLf ?? o.finalLf2 ?? o.finalLf ?? o.lf2 ?? o.lf ?? '');
    const rawUnit = existing.freightUnit || inspection.linkedPattiRate?.lfUnit || inspection.lfUnit || o.finalLfUnit2 || o.finalLfUnit || o.lfUnit2 || o.lfUnit || (o.baseRateUnit === 'per_quintal' ? 'per_qtl' : 'per_bag');
    const isQtl = String(rawUnit).toLowerCase().includes('qtl') || String(rawUnit).toLowerCase().includes('quintal');
    const unit: 'per_qtl' | 'per_bag' = isQtl ? 'per_qtl' : 'per_bag';
    const wb = existing.wbAmount !== undefined ? String(existing.wbAmount) : (inspection.lorryTransitDetail?.wbCharge ? String(inspection.lorryTransitDetail.wbCharge) : '0');
    const shortage = existing.shortageAmount !== undefined ? String(existing.shortageAmount) : '0';
    const lfAdv = existing.lfAdvanceBrk !== undefined ? String(existing.lfAdvanceBrk) : '0';
    const customAdd = Array.isArray(existing.customAdditions) ? existing.customAdditions : [];
    const customDed = Array.isArray(existing.customDeductions) ? existing.customDeductions : [];
    const loadedDate = existing.loadedDate || inspection.inspectionDate || entry.entryDate || '';
    const createdDate = existing.createdDate ? String(existing.createdDate).split('T')[0] : new Date().toISOString().split('T')[0];

    setLorryFreightModal({
      isOpen: true,
      entry,
      inspection,
      freightRate: rate !== undefined && rate !== null ? String(rate) : '',
      freightUnit: unit,
      wbAmount: wb,
      showWb: existing.showWb !== undefined ? !!existing.showWb : true,
      shortageAmount: shortage,
      showShortage: existing.showShortage !== undefined ? !!existing.showShortage : true,
      lfAdvanceBrk: lfAdv,
      showLfAdvance: existing.showLfAdvance !== undefined ? !!existing.showLfAdvance : true,
      customAdditions: customAdd,
      customDeductions: customDed,
      remarks: existing.remarks || '',
      loadedDate,
      createdDate,
      isSaving: false
    });
  };

  const handleSaveLorryFreight = async () => {
    if (!lorryFreightModal.entry || !lorryFreightModal.inspection) return;
    const { entry, inspection, freightRate, freightUnit, wbAmount, showWb, shortageAmount, showShortage, lfAdvanceBrk, showLfAdvance, customAdditions, customDeductions, remarks, loadedDate, createdDate } = lorryFreightModal;

    const bags = Number(getApprovedFullAvgBags(inspection.samplingStages || {}, inspection.bags) || 0);
    const resolvedRawNetWeight = inspection.lorryTransitDetail?.netWeight ?? inspection.netWeight ?? inspection.lorryTransitDetail?.partyNetWeight ?? inspection.partyNetWeight ?? (entry.lotAllotment?.physicalInspections?.find((i: any) => i.id === inspection.id)?.lorryTransitDetail?.netWeight) ?? 0;
    const netWeight = Number(resolvedRawNetWeight) || 0;

    if (freightUnit === 'per_qtl' && (!netWeight || netWeight <= 0)) {
      showNotification('Lorry Net Weight is required to calculate LF Per Quintal. Please record weighbridge weight first.', 'error');
      return;
    }

    const rateNum = Number(freightRate) || 0;
    const baseFreight = freightUnit === 'per_qtl'
      ? Number(((netWeight / 100) * rateNum).toFixed(2))
      : Number((bags * rateNum).toFixed(2));

    const totalCustomAdd = customAdditions.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const totalCustomDed = customDeductions.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const totalPayable = Number((baseFreight + (showWb ? Number(wbAmount) || 0 : 0) - (showShortage ? Number(shortageAmount) || 0 : 0) - (showLfAdvance ? Number(lfAdvanceBrk) || 0 : 0) + totalCustomAdd - totalCustomDed).toFixed(2));

    try {
      setLorryFreightModal(prev => ({ ...prev, isSaving: true }));
      const token = localStorage.getItem('token');
      const payload = {
        freightRate: rateNum,
        freightUnit,
        bags,
        netWeight: freightUnit === 'per_qtl' ? netWeight : null,
        baseFreight,
        wbAmount: showWb ? (Number(wbAmount) || 0) : 0,
        showWb,
        shortageAmount: showShortage ? (Number(shortageAmount) || 0) : 0,
        showShortage,
        lfAdvanceBrk: showLfAdvance ? (Number(lfAdvanceBrk) || 0) : 0,
        showLfAdvance,
        customAdditions,
        customDeductions,
        totalPayable,
        loadedDate,
        createdDate,
        remarks,
        status: 'done'
      };

      const res = await axios.post(`${API_URL}/sample-entries/inspections/${inspection.id}/lorry-freight`, payload, {
        headers: { Authorization: `Bearer ${token}` }
      });

      // Update inspectionProgress and entries in state so UI updates immediately
      setInspectionProgress(prev => {
        const currentProgress = prev[entry.id];
        if (!currentProgress || !Array.isArray(currentProgress.previousInspections)) return prev;
        const updated = currentProgress.previousInspections.map((insp: any) => {
          if (insp.id === inspection.id) {
            return {
              ...insp,
              lorryFreight: res.data.lorryFreight || payload
            };
          }
          return insp;
        });
        return {
          ...prev,
          [entry.id]: {
            ...currentProgress,
            previousInspections: updated
          }
        };
      });

      setEntries(prev => prev.map(e => {
        if (e.id === entry.id) {
          const rawInsps = (e as any).lotAllotment?.physicalInspections || e.physicalInspections || [];
          const updatedInsps = rawInsps.map((insp: any) => {
            if (insp.id === inspection.id) {
              return {
                ...insp,
                lorryFreight: res.data.lorryFreight || payload
              };
            }
            return insp;
          });
          return {
            ...e,
            physicalInspections: updatedInsps,
            lotAllotment: (e as any).lotAllotment ? {
              ...(e as any).lotAllotment,
              physicalInspections: updatedInsps
            } : (e as any).lotAllotment
          };
        }
        return e;
      }));

      showNotification('Paddy Lorry Freight Payment saved successfully!', 'success');
      setLorryFreightModal(prev => ({ ...prev, isOpen: false, isSaving: false }));
    } catch (err: any) {
      console.error('Error saving lorry freight:', err);
      showNotification(err.response?.data?.error || 'Failed to save lorry freight payment', 'error');
      setLorryFreightModal(prev => ({ ...prev, isSaving: false }));
    }
  };

  const getApprovedFullAvgBags = (stages: any, defaultBags: any) => {
    if (!stages) return defaultBags;
    const approvedKey = Object.keys(stages).find(key => {
      const baseKey = key.replace(/_hold_\d+$/, '').replace(/_reattempt_\d+$/, '');
      return baseKey === 'full_avg' && stages[key]?.approvalStatus === 'approved';
    });
    if (approvedKey && stages[approvedKey]?.actualBags !== undefined && stages[approvedKey]?.actualBags !== null) {
      return stages[approvedKey].actualBags;
    }
    const latestFullAvg = Object.keys(stages)
      .filter(key => key === 'full_avg' || key.startsWith('full_avg_'))
      .sort((a, b) => {
        const timeA = new Date(stages[a].reportedAt || stages[a].holdAt || stages[a].createdAt || 0).getTime();
        const timeB = new Date(stages[b].reportedAt || stages[b].holdAt || stages[b].createdAt || 0).getTime();
        return timeB - timeA;
      });
    if (latestFullAvg.length > 0) {
      const key = latestFullAvg[0];
      if (stages[key]?.actualBags !== undefined && stages[key]?.actualBags !== null) {
        return stages[key].actualBags;
      }
    }
    return defaultBags;
  };

  const resolveMediaUrl = (value?: string | null) => {
    const url = String(value || '').trim();
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    const baseUrl = API_URL.replace(/\/api\/?$/, '');
    return url.startsWith('/') ? `${baseUrl}${url}` : `${baseUrl}/${url}`;
  };

  const handlePartyClick = async (entry: any) => {
    let progress = inspectionProgress[entry.id];
    if (!progress) {
      try {
        setLoading(true);
        const token = localStorage.getItem('token');
        const response = await axios.get(`${API_URL}/sample-entries/${entry.id}/inspection-progress`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        progress = response.data;
        setInspectionProgress(prev => ({ ...prev, [entry.id]: progress }));
      } catch (err) {
        console.error('Error loading inspection progress for comparison:', err);
      } finally {
        setLoading(false);
      }
    }

    if (progress && progress.previousInspections && progress.previousInspections.length > 0) {
      setSelectedLorryForComparison({
        partyName: entry.partyName || entry.lorryNumber || 'DIRECT LOADED VEHICLE',
        variety: entry.variety || '',
        location: entry.location || '',
        totalBags: progress.totalBags,
        inspectedBags: progress.inspectedBags,
        remainingBags: progress.remainingBags,
        previousInspections: progress.previousInspections,
        lotAllotment: entry.lotAllotment,
        singleLorryMode: false
      });
    } else {
      showNotification('No progressive physical inspection trips loaded/submitted yet for this lot.', 'error');
    }
  };

  const openDetailEntry = async (entry: SampleEntry) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API_URL}/sample-entries/${entry.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setDetailModalEntry((response.data || entry) as SampleEntry);
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to load entry details', 'error');
      setDetailModalEntry(entry);
    }
  };

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(20);
  const [totalEntries, setTotalEntries] = useState(0);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [brokerOptions, setBrokerOptions] = useState<string[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [varietyOptions, setVarietyOptions] = useState<string[]>([]);  // Filters
  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    broker: '',
    variety: '',
    party: '',
    status: ''
  });



  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadSupervisors();
  }, []);

  // Reset page to 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filters]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadEntries();
  }, [currentPage, filters]);

  const applyFilters = (allEntries: any[]) => {
    return allEntries.filter((entry: any) => {
      // Date filter
      if (filters.startDate) {
        const entryDate = new Date(entry.entryDate);
        const startDate = new Date(filters.startDate);
        if (entryDate < startDate) return false;
      }
      if (filters.endDate) {
        const entryDate = new Date(entry.entryDate);
        const endDate = new Date(filters.endDate);
        if (entryDate > endDate) return false;
      }
      // Broker filter
      if (filters.broker && !entry.brokerName?.toLowerCase().includes(filters.broker.toLowerCase())) {
        return false;
      }
      // Variety filter
      if (filters.variety && !entry.variety?.toLowerCase().includes(filters.variety.toLowerCase())) {
        return false;
      }
      // Party filter
      if (filters.party && !entry.partyName?.toLowerCase().includes(filters.party.toLowerCase())) {
        return false;
      }
      // Status filter
      if (filters.status && entry.workflowStatus !== filters.status) {
        return false;
      }
      return true;
    });
  };

  const loadEntries = async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      const token = localStorage.getItem('token');

      // Fetch entries with multiple statuses to ensure they don't disappear after workflow progresses
      const [lotAllotmentResponse, physicalInspectionResponse, inventoryResponse, ownerFinancialResponse, managerFinancialResponse, finalReviewResponse, completedResponse] = await Promise.all([
        axios.get(`${API_URL}/sample-entries/by-role?status=LOT_ALLOTMENT&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        axios.get(`${API_URL}/sample-entries/by-role?status=PHYSICAL_INSPECTION&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        axios.get(`${API_URL}/sample-entries/by-role?status=INVENTORY_ENTRY&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        axios.get(`${API_URL}/sample-entries/by-role?status=OWNER_FINANCIAL&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        axios.get(`${API_URL}/sample-entries/by-role?status=MANAGER_FINANCIAL&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        axios.get(`${API_URL}/sample-entries/by-role?status=FINAL_REVIEW&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        }),
        axios.get(`${API_URL}/sample-entries/by-role?status=COMPLETED&pageSize=1000`, {
          headers: { Authorization: `Bearer ${token}` }
        })
      ]);

      const lotAllotmentEntries = (lotAllotmentResponse.data as any).entries || [];
      const physicalInspectionEntries = (physicalInspectionResponse.data as any).entries || [];
      const inventoryEntries = (inventoryResponse.data as any).entries || [];
      const ownerFinancialEntries = (ownerFinancialResponse.data as any).entries || [];
      const managerFinancialEntries = (managerFinancialResponse.data as any).entries || [];
      const finalReviewEntries = (finalReviewResponse.data as any).entries || [];
      const completedEntries = (completedResponse.data as any).entries || [];

      // Combine all arrays and remove duplicates
      const allMap = new Map();
      [...lotAllotmentEntries, ...physicalInspectionEntries, ...inventoryEntries, ...ownerFinancialEntries, ...managerFinancialEntries, ...finalReviewEntries, ...completedEntries].forEach((entry: any) => {
        allMap.set(entry.id, entry);
      });
      let allEntries = Array.from(allMap.values()).filter((entry: any) => { if (!entry.lotAllotment || !entry.lotAllotment.allottedToSupervisorId) return false; const isCompleted = entry.lotAllotment.closedAt && ((entry.lotAllotment as any).completionType === "COMPLETED" || (!(entry.lotAllotment as any).completionType && String(entry.lotAllotment.closedReason || "").toLowerCase().includes("completed"))); return !isCompleted; });

      // Extract unique broker and variety options for dropdowns
      const brokerSet = new Set(allEntries.map((e: any) => e.brokerName).filter(Boolean));
      const varietySet = new Set(allEntries.map((e: any) => e.variety).filter(Boolean));
      const brokers = Array.from(brokerSet).sort();
      const varieties = Array.from(varietySet).sort();
      setBrokerOptions(brokers);
      setVarietyOptions(varieties);

      // Apply filters
      allEntries = applyFilters(allEntries);

      const sortedAllEntries = [...allEntries].sort((a, b) => {
        const dateCompare = getEffectiveDate(b).getTime() - getEffectiveDate(a).getTime();
        if (dateCompare !== 0) return dateCompare;
        const brokerCompare = String(a.brokerName || '').localeCompare(String(b.brokerName || ''));
        if (brokerCompare !== 0) return brokerCompare;
        const serialA = Number.isFinite(Number(a.serialNo)) ? Number(a.serialNo) : null;
        const serialB = Number.isFinite(Number(b.serialNo)) ? Number(b.serialNo) : null;
        if (serialA !== null && serialB !== null && serialA !== serialB) return serialA - serialB;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });

      setTotalEntries(sortedAllEntries.length);

      // Apply pagination
      const startIndex = (currentPage - 1) * pageSize;
      const paginatedEntries = sortedAllEntries.slice(startIndex, startIndex + pageSize);
      setEntries(paginatedEntries);

      // Pre-populate selected supervisors with current assignments
      const preSelected: { [key: string]: number } = {};
      allEntries.forEach((entry: SampleEntry) => {
        if (entry.lotAllotment?.allottedToSupervisorId) {
          preSelected[entry.id] = entry.lotAllotment.allottedToSupervisorId;
        }
      });
      setSelectedSupervisors(preSelected);

      // Load offering data in batch
      const offerCache: { [key: string]: any } = {};
      if (allEntries.length > 0) {
        try {
          const ids = allEntries.map((e: SampleEntry) => e.id).join(',');
          const offerRes = await axios.get(`${API_URL}/sample-entries/offering-data-batch?ids=${ids}`, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (offerRes.data) {
            Object.assign(offerCache, offerRes.data);
          }
        } catch {
          // Fallback to individual calls if batch fails
          for (const entry of allEntries) {
            try {
              const offerRes = await axios.get(`${API_URL}/sample-entries/${entry.id}/offering-data`, {
                headers: { Authorization: `Bearer ${token}` }
              });
              if (offerRes.data) offerCache[entry.id] = offerRes.data;
            } catch { /* skip */ }
          }
        }
      }
      setOfferingCache(offerCache);

      // Calculate inspection progress locally for each entry
      const progressCache: { [key: string]: InspectionProgress } = {};
      allEntries.forEach((entry: SampleEntry) => {
        const totalBags = entry.lotAllotment?.allottedBags || entry.bags || 0;
        const inspections = entry.lotAllotment?.physicalInspections || [];
        const inspectedBags = inspections.reduce((sum, inspection) => sum + (inspection.bags || 0), 0);
        const remainingBags = entry.lotAllotment?.closedAt ? 0 : Math.max(0, totalBags - inspectedBags);
        const progressPercentage = entry.lotAllotment?.closedAt ? 100 : Math.min(100, (totalBags > 0 ? (inspectedBags / totalBags) * 100 : 0));
        
        progressCache[entry.id] = {
          totalBags,
          inspectedBags,
          remainingBags,
          progressPercentage,
          previousInspections: (() => {
            let mapped = inspections.map(inspection => ({
              id: inspection.id,
              inspectionDate: inspection.inspectionDate,
              lorryNumber: inspection.lorryNumber,
              bags: inspection.bags,
              cutting1: inspection.cutting1,
              cutting2: inspection.cutting2,
              bend: inspection.bend,
              bend2: (inspection as any).bend2,
              samplingStages: (inspection as any).samplingStages || {},
              reportedBy: inspection.reportedBy || { username: 'System' },
              createdAt: (inspection as any).createdAt,
              linkedPattiRate: (inspection as any).linkedPattiRate,
              lorryFreight: (inspection as any).lorryFreight,
              lorryTransitDetail: (inspection as any).lorryTransitDetail,
              netWeight: (inspection as any).lorryTransitDetail?.netWeight || (inspection as any).netWeight,
              partyNetWeight: (inspection as any).lorryTransitDetail?.partyNetWeight || (inspection as any).partyNetWeight
            }));

            if (mapped.length > 1) {
              const lotAvgIdx = mapped.findIndex(i => (i.lorryNumber || '').trim().toUpperCase() === 'LOT_AVG');
              if (lotAvgIdx !== -1) {
                const realLorryInsp = mapped.find(i => (i.lorryNumber || '').trim().toUpperCase() !== 'LOT_AVG');
                if (realLorryInsp) {
                  const lotAvgInsp = mapped[lotAvgIdx];
                  if (lotAvgInsp.samplingStages && lotAvgInsp.samplingStages.lot_avg) {
                    if (!realLorryInsp.samplingStages) realLorryInsp.samplingStages = {};
                    if (!realLorryInsp.samplingStages.lot_avg) {
                      realLorryInsp.samplingStages.lot_avg = lotAvgInsp.samplingStages.lot_avg;
                    }
                  }
                  mapped = mapped.filter((_, idx) => idx !== lotAvgIdx);
                }
              }
            }

            // Sort progressive trips chronologically — match backend order: inspectionDate ASC, createdAt ASC, id ASC
            mapped.sort((a, b) => {
              const dateA = a.inspectionDate ? new Date(a.inspectionDate).getTime() : 0;
              const dateB = b.inspectionDate ? new Date(b.inspectionDate).getTime() : 0;
              if (dateA !== dateB) return dateA - dateB;
              const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
              const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
              if (createdA !== createdB) return createdA - createdB;
              return (a.id || 0) - (b.id || 0);
            });

            return mapped;
          })()
        };
      });
      setInspectionProgress(progressCache);

    } catch (error: any) {
      console.error('Error loading allotted entries:', error);
      showNotification(error.response?.data?.error || 'Failed to load entries', 'error');
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  const loadInspectionProgress = async (entryId: string) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get<InspectionProgress>(`${API_URL}/sample-entries/${entryId}/inspection-progress`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setInspectionProgress(prev => ({
        ...prev,
        [entryId]: response.data as InspectionProgress
      }));
    } catch (error: any) {
      console.error('Failed to load inspection progress for', entryId, error);
      setInspectionProgress(prev => ({
        ...prev,
        [entryId]: {
          totalBags: 0,
          inspectedBags: 0,
          remainingBags: 0,
          progressPercentage: 0,
          previousInspections: []
        }
      }));
    }
  };

  const loadSupervisors = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API_URL}/sample-entries/paddy-supervisors?staffType=location`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const locationStaff = (response.data as any).users || [];
      setSupervisors(locationStaff);
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to load supervisors', 'error');
    }
  };

  const handleSupervisorChange = (entryId: string, supervisorId: number) => {
    setSelectedSupervisors(prev => ({
      ...prev,
      [entryId]: supervisorId
    }));
  };

  const handleReassign = async (entryId: string) => {
    const supervisorId = selectedSupervisors[entryId];
    const entry = entries.find(e => e.id === entryId);

    if (!supervisorId) {
      showNotification('Please select a physical supervisor', 'error');
      return;
    }

    // Check if supervisor actually changed
    if (entry?.lotAllotment?.allottedToSupervisorId === supervisorId) {
      showNotification('Please select a different supervisor to reassign', 'error');
      return;
    }

    try {
      const token = localStorage.getItem('token');

      // Update existing lot allotment
      await axios.put(
        `${API_URL}/sample-entries/${entryId}/lot-allotment`,
        {
          physicalSupervisorId: supervisorId
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      showNotification('Physical supervisor reassigned successfully', 'success');
      loadEntries();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to reassign supervisor', 'error');
    }
  };

  const handleCloseLot = async (entryId: string, reason?: string) => {
    const progress = inspectionProgress[entryId];

    if (!progress || progress.inspectedBags === 0) {
      showNotification('Cannot close lot with 0 inspected bags. At least one inspection trip is required.', 'error');
      return;
    }

    try {
      const token = localStorage.getItem('token');
      await axios.post(
        `${API_URL}/sample-entries/${entryId}/close-lot`,
        { reason: reason || `Party did not send remaining ${progress.remainingBags} bags` },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      showNotification(
        `Lot closed successfully! ${progress.inspectedBags} bags proceed to inventory. ${progress.remainingBags} bags marked as not received.`,
        'success'
      );
      setIsCloseModalOpen(false);
      setClosingEntryId(null);
      loadEntries();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to close lot', 'error');
    }
  };

  const handleCompleteLot = async (entryId: string) => {
    try {
      const entry = entries.find(e => e.id === entryId);
      if (entry && entry.lotAllotment) {
        const inspections = (entry.lotAllotment.physicalInspections || [])
          .filter((insp: any) => {
            const num = (insp.lorryNumber || '').trim().toUpperCase();
            return num !== 'LOT_AVG' && num !== 'BALANCED_LOT';
          });
        const hasUnlinked = inspections.some(insp => !insp.linkedPattiRate);
        if (hasUnlinked) {
          showNotification('Cannot complete lot: One or more lorry trips are not linked with a rate.', 'error');
          return;
        }
      }

      const token = localStorage.getItem('token');
      const response = await axios.post(
        `${API_URL}/sample-entries/${entryId}/complete-loading`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );

      showNotification(
        `Lot completed successfully! It has been moved to inventory entry stage with ${response.data.bags} bags.`,
        'success'
      );
      loadEntries();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to complete lot', 'error');
    }
  };

  const triggerCompleteLot = (entryId: string, partyName: string) => {
    setCompletingEntryId(entryId);
    setIsCompleteModalOpen(true);
  };

  const openFr2Form = (entryId: string, mode: 'resume' | 'fill') => {
    const o = offeringCache[entryId] || {};
    // If FR2 was already submitted, respect cleared/empty _2 values so missing fields open empty.
    // Only fall back to FR1 values when FR2 has never been set (first-time Add FR2 / Resume).
    const fr2AlreadySet = o.finalBaseRate2 != null && o.finalBaseRate2 !== '';
    const fr2Num = (k2: string, ...k1: string[]) => {
      if (fr2AlreadySet) return cleanFr2Int(o[k2]);
      const fallback = k1.map(k => o[k]).find(v => v != null && v !== '');
      return cleanFr2Int(fallback);
    };
    setFr2Data({
      finalBaseRate2: fr2Num('finalBaseRate2', 'finalBaseRate', 'offerBaseRateValue'),
      finalSute2: fr2Num('finalSute2', 'finalSute', 'sute'),
      finalSuteUnit2: o.finalSuteUnit2 ?? o.finalSuteUnit ?? o.suteUnit ?? 'per_ton',
      finalPrice2: fr2Num('finalPrice2', 'finalPrice'),
      hamali2: fr2Num('hamali2', 'hamali'),
      hamaliUnit2: o.hamaliUnit2 ?? o.hamaliUnit ?? 'per_bag',
      brokerage2: fr2Num('brokerage2', 'brokerage'),
      brokerageUnit2: o.brokerageUnit2 ?? o.brokerageUnit ?? 'per_bag',
      lf2: fr2Num('lf2', 'lf'),
      lfUnit2: o.lfUnit2 ?? o.lfUnit ?? 'per_bag',
      egbValue2: fr2Num('egbValue2', 'egbValue'),
      egbType2: o.egbType2 ?? o.egbType ?? 'mill',
      cdValue2: fr2Num('cdValue2', 'cdValue'),
      cdUnit2: o.cdUnit2 ?? o.cdUnit ?? 'lumps',
      bankLoanValue2: fr2Num('bankLoanValue2', 'bankLoanValue'),
      bankLoanUnit2: o.bankLoanUnit2 ?? o.bankLoanUnit ?? 'lumps',
      paymentConditionValue2: fr2Num('paymentConditionValue2', 'paymentConditionValue') || '15',
      paymentConditionUnit2: o.paymentConditionUnit2 ?? o.paymentConditionUnit ?? 'days',
      finalRemarks2: o.finalRemarks2 ?? ''
    });
    if (mode === 'resume') {
      setFr2StandaloneEntryId(null);
      setResumingEntryId(entryId);
      setShowFR2Prompt(true);
    } else {
      setResumingEntryId(null);
      setFr2StandaloneEntryId(entryId);
      setShowFR2Form(true);
    }
  };

  const triggerResumeLot = (entryId: string) => openFr2Form(entryId, 'resume');
  const openFr2Fill = (entryId: string) => openFr2Form(entryId, 'fill');

  // FR2 missing-field helpers for the FR2 form (mirrors FR1 missing-value highlighting)
  const fr2FormOffering = () => {
    const activeId = resumingEntryId || fr2StandaloneEntryId;
    return activeId ? (offeringCache[activeId] || {}) : {};
  };
  const fr2FormMissing = (key: string): boolean => {
    const v = fr2Data[key];
    switch (key) {
      case 'finalBaseRate2':
      case 'finalSute2':
      case 'brokerage2':
        return !(parseFloat(v ?? '') > 0);
      case 'hamali2':
        return !hasPositiveAmount(v);
      case 'lf2':
        return hasLfForRateType(fr2FormOffering().baseRateType) && !(parseFloat(v ?? '') > 0);
      case 'cdValue2':
        return !!fr2FormOffering().cdEnabled && !(parseFloat(v ?? '') > 0);
      case 'bankLoanValue2':
        return !!fr2FormOffering().bankLoanEnabled && !(parseFloat(v ?? '') > 0);
      default:
        return false;
    }
  };
  const fr2FormMissingLabels = [
    fr2FormMissing('finalBaseRate2') ? 'Final Rate' : '',
    fr2FormMissing('finalSute2') ? 'Sute' : '',
    fr2FormMissing('hamali2') ? 'Hamali' : '',
    fr2FormMissing('brokerage2') ? 'Brokerage' : '',
    fr2FormMissing('lf2') ? 'LF' : '',
    fr2FormMissing('cdValue2') ? 'CD' : '',
    fr2FormMissing('bankLoanValue2') ? 'Bank Loan' : ''
  ].filter(Boolean);

  const executeResumeLot = async () => {
    if (!resumingEntryId) return;
    try {
      const token = localStorage.getItem('token');
      await axios.post(`${API_URL}/sample-entries/${resumingEntryId}/resume-lot`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      showNotification('Lot resumed successfully', 'success');
      loadEntries();
      setIsResumeModalOpen(false);
      setResumingEntryId(null);
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to resume lot', 'error');
    }
  };

  const toggleExpand = (entryId: string) => {
    setExpandedEntries(prev => ({
      ...prev,
      [entryId]: !prev[entryId]
    }));
  };

  const getProgressColor = (percentage: number) => {
    if (percentage >= 100) return '#2e7d32';
    if (percentage >= 50) return '#d97706';
    return '#dc2626';
  };

  const formatEditDecimal = (val: any) => {
    if (val === undefined || val === null || val === '') return '';
    const num = Number(val);
    return isNaN(num) ? val.toString() : num.toString();
  };

  const handleEditInspection = (entryId: string, inspection: PreviousInspection) => {

    const c1 = formatEditDecimal(inspection.cutting1);
    const c2 = formatEditDecimal(inspection.cutting2);
    const cuttingText = (c2 && c2 !== '0') ? `${c1}x${c2}` : c1;

    const b1 = formatEditDecimal(inspection.bend);
    const b2 = formatEditDecimal(inspection.bend2);
    const bendText = (b2 && b2 !== '0') ? `${b1}x${b2}` : b1;

    setEditingInspection({
      entryId,
      inspectionId: inspection.id,
      data: {
        lorryNumber: inspection.lorryNumber || '',
        bags: inspection.bags?.toString() || '',
        cutting: cuttingText,
        bend: bendText,
        remarks: ''
      }
    });
  };

  const handleOpenEditValues = (entry: SampleEntry, mode: 'dispute' | 'hmlf') => {
    const o = offeringCache[entry.id] || {};
    setEditValuesEntry(entry);
    setEditMode(mode);
    setEditValuesData({
      finalBaseRate: formatEditDecimal(o.finalBaseRate ?? o.offerBaseRateValue),
      baseRateType: o.baseRateType || 'PD_LOOSE',
      sute: formatEditDecimal(o.finalSute ?? o.sute),
      suteUnit: o.finalSuteUnit || o.suteUnit || 'per_bag',
      moistureValue: formatEditDecimal(o.moistureValue),
      hamali: formatEditDecimal(o.hamali),
      hamaliUnit: o.hamaliUnit || 'per_bag',
      brokerage: formatEditDecimal(o.brokerage),
      brokerageUnit: o.brokerageUnit || 'per_bag',
      lf: formatEditDecimal(o.lf),
      lfUnit: o.lfUnit || 'per_bag',
      egbValue: formatEditDecimal(o.egbValue),
      egbType: o.egbType || ((o.egbValue && parseFloat(o.egbValue) > 0) ? 'purchase' : 'mill'),
      disputeBaseRate: formatEditDecimal(o.disputeBaseRate ?? o.finalBaseRate ?? o.offerBaseRateValue),
      disputeBaseRateType: o.disputeBaseRateType || o.baseRateType || 'PD_LOOSE',
      revisedHamali: formatEditDecimal(o.revisedHamali ?? o.hamali),
      revisedLf: formatEditDecimal(o.revisedLf ?? o.lf),
      revisedRateOption: o.revisedRateOption || 'final',
      linkedDisputeRequestId: '',
      linkedRevisionId: '',
      disputeReason: ''
    });
  };

  const handleHamaliToggle = async (entry: SampleEntry, enabled: boolean) => {
    try {
      const token = localStorage.getItem('token');
      await axios.post(
        `${API_URL}/sample-entries/${entry.id}/final-price`,
        { hamaliEnabled: enabled },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      showNotification(`Hamali set to ${enabled ? 'Yes' : 'No'}`, 'success');
      loadEntries();
    } catch (err: any) {
      showNotification(err.response?.data?.error || 'Failed to update Hamali', 'error');
    }
  };

  const handleSaveEditValues = async () => {
    if (!editValuesEntry || isSavingValues) return;
    try {
      setIsSavingValues(true);
      const token = localStorage.getItem('token');
      
      const isManager = user?.role === 'manager' || user?.role === 'ceo';
      const payload: any = { isFinalized: isManager ? false : true };
      if (isManager) {
        payload.fillMissingValues = true;
      }
      
      if (editMode === 'dispute') {
        payload.disputeBaseRate = editValuesData.disputeBaseRate;
        payload.disputeBaseRateType = editValuesData.disputeBaseRateType;
        payload.finalSute = editValuesData.sute;
        payload.finalSuteUnit = editValuesData.suteUnit;
        payload.moistureValue = editValuesData.moistureValue;
        payload.revisedRateOption = editValuesData.revisedRateOption;
        if (editValuesData.revisedRateOption === 'dispute') {
          payload.linkedRevisionId = editValuesData.linkedRevisionId;
        } else {
          payload.revisedHamali = null;
          payload.revisedLf = null;
          payload.linkedRevisionId = null;
        }
        payload.disputeReason = editValuesData.disputeReason;
      } else if (editMode === 'hmlf') {
        const o = offeringCache[editValuesEntry.id] || {};
        const pendingDisputeRequests = getPendingDisputeRequests(o);
        const hasApprovedDispute = !(o.disputeBaseRate === undefined || o.disputeBaseRate === null || o.disputeBaseRate === '');
        if (editValuesData.revisedRateOption === 'dispute') {
          if (!hasApprovedDispute && pendingDisputeRequests.length === 0) {
            showNotification('Cannot set revised rate for dispute: no dispute rate exists for this lot. Please set a dispute rate first.', 'error');
            setIsSavingValues(false);
            return;
          }
          const approvedDisputes = Array.isArray(o.disputeVersions)
            ? o.disputeVersions.filter((v: any) => v.type === 'dispute' || (!v.type && v.disputeBaseRate !== undefined && v.disputeBaseRate !== null && v.disputeBaseRate !== ''))
            : [];
          const hasLegacyApproved = approvedDisputes.length === 0 && (o.disputeBaseRate !== undefined && o.disputeBaseRate !== null && o.disputeBaseRate !== '');
          const totalDisputes = approvedDisputes.length + pendingDisputeRequests.length + (hasLegacyApproved ? 1 : 0);

          if (totalDisputes > 1 && !String(editValuesData.linkedDisputeRequestId || '').trim()) {
            showNotification('Please select which dispute this HM/LF revision belongs to.', 'error');
            setIsSavingValues(false);
            return;
          }
        }
        payload.revisedHamali = editValuesData.revisedHamali;
        payload.hamaliUnit = editValuesData.hamaliUnit;
        payload.revisedLf = editValuesData.revisedLf;
        payload.lfUnit = editValuesData.lfUnit;
        payload.revisedRateOption = editValuesData.revisedRateOption;
        if (editValuesData.revisedRateOption === 'dispute' && String(editValuesData.linkedDisputeRequestId || '').trim()) {
          payload.linkedDisputeRequestId = editValuesData.linkedDisputeRequestId;
        }
      }
      
      await axios.post(
        `${API_URL}/sample-entries/${editValuesEntry.id}/final-price`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      showNotification('Values updated successfully', 'success');
      setEditValuesEntry(null);
      setEditMode(null);
      loadEntries();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to save values', 'error');
    } finally {
      setIsSavingValues(false);
    }
  };

  const handleSaveInspection = async () => {
    if (!editingInspection) return;
    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API_URL}/sample-entries/${editingInspection.entryId}/physical-inspection/${editingInspection.inspectionId}`,
        {
          lorryNumber: editingInspection.data.lorryNumber,
          bags: editingInspection.data.bags ? parseInt(editingInspection.data.bags) : undefined,
          cutting1: (() => { const parts = (editingInspection.data.cutting || '').split(/[xX×]/); return parseFloat(parts[0]?.trim()) || undefined; })(),
          cutting2: (() => { const parts = (editingInspection.data.cutting || '').split(/[xX×]/); return parts.length > 1 ? (parseFloat(parts[1]?.trim()) || 0) : 0; })(),
          bend: (() => { const parts = (editingInspection.data.bend || '').split(/[xX×]/); return parseFloat(parts[0]?.trim()) || undefined; })(),
          bend2: (() => { const parts = (editingInspection.data.bend || '').split(/[xX×]/); return parts.length > 1 ? (parseFloat(parts[1]?.trim()) || 0) : 0; })(),
          remarks: editingInspection.data.remarks || undefined
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      showNotification('Inspection updated successfully', 'success');
      setEditingInspection(null);
      await loadInspectionProgress(editingInspection.entryId);
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to update inspection', 'error');
    }
  };

  // Group entries by Date + Broker
  const groupedEntries: Record<string, Record<string, SampleEntry[]>> = {};
  entries.forEach(entry => {
    const d = getEffectiveDate(entry);
    const dateKey = entry.entryDate
      ? `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`
      : 'No Date';
    const brokerKey = entry.brokerName || 'Unknown';
    if (!groupedEntries[dateKey]) groupedEntries[dateKey] = {};
    if (!groupedEntries[dateKey][brokerKey]) groupedEntries[dateKey][brokerKey] = [];
    groupedEntries[dateKey][brokerKey].push(entry);
  });

  return (
    <div>
      {/* Filters hidden */}

      <div style={{ overflowX: 'auto', backgroundColor: 'white', border: '1px solid #999' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: '20px', color: '#666' }}>Loading...</div>
        ) : entries.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px', color: '#999' }}>No allotted supervisors found</div>
        ) : (
          Object.entries(groupedEntries).map(([dateKey, brokerGroups]) => (
            <div key={dateKey} style={{ marginBottom: '20px' }}>
              {Object.entries(brokerGroups).sort(([a], [b]) => a.localeCompare(b)).map(([brokerName, brokerEntries], brokerIdx) => {
                // Sort broker entries by serialNo ascending
                const orderedEntries = [...brokerEntries].sort((a, b) => {
                  const serialA = Number.isFinite(Number(a.serialNo)) ? Number(a.serialNo) : null;
                  const serialB = Number.isFinite(Number(b.serialNo)) ? Number(b.serialNo) : null;
                  if (serialA !== null && serialB !== null && serialA !== serialB) return serialA - serialB;
                  return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
                });

                return (
                  <div key={brokerName} style={{ marginBottom: '0px' }}>
                    {/* Date bar — only first broker */}
                    {brokerIdx === 0 && (
                      <div style={{
                        background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
                        color: 'white', padding: '6px 10px', fontWeight: '700', fontSize: '14px',
                        textAlign: 'center', letterSpacing: '0.5px'
                      }}>
                        {dateKey} &nbsp;&nbsp; Paddy Sample
                      </div>
                    )}
                    {/* Broker name bar */}
                    <div style={{
                      background: '#e8eaf6',
                      color: '#000', padding: '3px 10px', fontWeight: '700', fontSize: '12px',
                      display: 'flex', alignItems: 'center', gap: '4px', borderBottom: '1px solid #c5cae9'
                    }}>
                      <span style={{ fontSize: '12px', fontWeight: '800' }}>{brokerIdx + 1}.</span> {brokerName}
                    </div>
                    <table style={{ width: '100%', minWidth: '1300px', borderCollapse: 'collapse', fontSize: '12px', tableLayout: 'fixed', border: '1px solid #000' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#1a237e', color: 'white' }}>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '3.5%' }}>SL No</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '3.5%' }}>Type</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '4.5%' }}>Bags</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '3.5%' }}>Pkg</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'left',   whiteSpace: 'normal', wordBreak: 'break-word', width: '15%' }}>Party Name</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'left',   whiteSpace: 'normal', wordBreak: 'break-word', width: '11%' }}>Paddy Location</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'left',   whiteSpace: 'normal', wordBreak: 'break-word', width: '11%' }}>Variety</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '5.5%' }}>Loaded</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '5.5%' }}>Balance</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'center', whiteSpace: 'normal', wordBreak: 'break-word', width: '9%' }}>Progress</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'left',   whiteSpace: 'normal', wordBreak: 'break-word', width: '9%' }}>Supervisor</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'left',   whiteSpace: 'normal', wordBreak: 'break-word', width: '9%' }}>Change To</th>
                          <th style={{ border: '1px solid #000', padding: '3px', fontWeight: '700', fontSize: '12px', textAlign: 'left',   whiteSpace: 'normal', wordBreak: 'break-word', width: '180px', minWidth: '180px' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderedEntries.map((entry, index) => {
                          const currentSupervisor = entry.lotAllotment?.supervisor;
                          const hasChanged = currentSupervisor && selectedSupervisors[entry.id] !== currentSupervisor.id;
                          const progress = inspectionProgress[entry.id];
                          const progressPercentage = progress?.progressPercentage || 0;
                          const hasPreviousInspections = progress && progress.previousInspections && progress.previousInspections.length > 0;
                          const hasActiveHoldStage = (() => {
                             if (!progress?.previousInspections) return false;
                             return progress.previousInspections.some((insp: any) => {
                               const stages = insp.samplingStages || {};
                               return Object.keys(stages).some(key => stages[key]?.approvalStatus === 'hold');
                             });
                           })();

                          const formatTitleCase = (str: string) => str ? str.replace(/\b\w/g, c => c.toUpperCase()) : '';
                          const partyNameText = entry.partyName ? formatTitleCase(entry.partyName).trim() : '';
                          const lorryText = entry.lorryNumber ? entry.lorryNumber.toUpperCase() : '';
                          const isRLEntry = entry.entryType === 'DIRECT_LOADED_VEHICLE' || 
                                            entry.entryType === 'READY_LORRY' || 
                                            (entry as any).originalEntryType === 'DIRECT_LOADED_VEHICLE' || 
                                            (entry as any).originalEntryType === 'READY_LORRY';
                          const partyLabel = isRLEntry ? (lorryText || partyNameText || '-') : (partyNameText || lorryText || '-');
                          const showLorrySecondLine = isRLEntry
                            && !!partyNameText
                            && !!lorryText
                            && partyNameText.toUpperCase() !== lorryText;

                          return (
                            <React.Fragment key={entry.id}>
                              <tr style={{ backgroundColor: index % 2 === 0 ? '#f9f9f9' : 'white' }}>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center', fontSize: '12px', fontWeight: '700', color: '#1a1a1a' }}>
                                  {index + 1}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center', fontWeight: '700' }}>
                                  {(() => {
                                    const typeCode = getDisplayedEntryTypeCode(entry);
                                    const isResample = isConvertedResampleType(entry);
                                    if (isResample) {
                                      const orig = getOriginalEntryTypeCode(entry);
                                      const conv = getConvertedEntryTypeCode(entry);
                                      return (
                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1px' }}>
                                          <span style={{ fontSize: '9px', fontWeight: 800, color: getEntryTypeTextColor(orig) }}>{orig}</span>
                                          <span style={{
                                            display: 'inline-block',
                                            minWidth: '28px',
                                            padding: '1px 4px',
                                            borderRadius: '3px',
                                            fontSize: '11px',
                                            fontWeight: 800,
                                            textAlign: 'center',
                                            color: conv === 'RL' || conv === 'LS' ? '#fff' : '#166534',
                                            backgroundColor: conv === 'RL' ? '#1565c0' : conv === 'LS' ? '#c2410c' : '#fff',
                                            border: conv === 'MS' ? '1px solid #166534' : 'none'
                                          }}>{conv}</span>
                                        </div>
                                      );
                                    }
                                    return (
                                      <span style={{
                                        display: 'inline-block',
                                        minWidth: '28px',
                                        padding: '1px 4px',
                                        borderRadius: '3px',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        textAlign: 'center',
                                        color: typeCode === 'RL' || typeCode === 'LS' ? '#fff' : '#166534',
                                        backgroundColor: typeCode === 'RL' ? '#1565c0' : typeCode === 'LS' ? '#c2410c' : '#fff',
                                        border: typeCode === 'MS' ? '1px solid #166534' : 'none'
                                      }}>{typeCode}</span>
                                    );
                                  })()}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center', fontSize: '12px', fontWeight: '700', color: '#1a1a1a' }}>
                                  {entry.lotAllotment?.allottedBags || entry.bags}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center', fontSize: '12px', color: '#1a1a1a' }}>
                                  {entry.packaging ? (String(entry.packaging).toLowerCase().includes('kg') ? entry.packaging : `${entry.packaging} Kg`) : '75 Kg'}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'left', fontSize: '12px' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                    <span
                                      onClick={() => openDetailEntry(entry)}
                                      style={{
                                        color: '#1565c0',
                                        textDecoration: 'underline',
                                        cursor: 'pointer',
                                        fontWeight: '700',
                                        fontSize: '13px'
                                      }}
                                    >
                                      {partyLabel}
                                    </span>
                                    {showLorrySecondLine ? (
                                      <div style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>{partyNameText}</div>
                                    ) : null}
                                  </div>
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'left', fontSize: '12px', color: '#1a1a1a' }}>
                                  {entry.location ? formatTitleCase(entry.location) : '-'}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'left', fontSize: '12px', color: '#1a1a1a' }}>
                                  {entry.variety ? formatTitleCase(entry.variety) : '-'}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center', fontSize: '12px', fontWeight: '700', color: '#4CAF50' }}>
                                  {progress?.inspectedBags || 0}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center', fontSize: '12px' }}>
                                  {(() => {
                                    const allottedBags = entry.lotAllotment?.allottedBags || entry.bags || 0;
                                    const totalInspected = progress?.inspectedBags || 0;
                                    const diff = totalInspected - allottedBags;
                                    return (
                                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                        {entry.lotAllotment?.closedAt ? (
                                          <div style={{ color: '#d32f2f', fontWeight: 'bold', fontSize: '11px', marginTop: '2px' }}>0 (Closed)</div>
                                        ) : diff > 0 ? (
                                          <div style={{ color: '#1d4ed8', fontWeight: 'bold', fontSize: '11px', marginTop: '2px' }}>+{diff}</div>
                                        ) : diff < 0 ? (
                                          <div style={{ color: '#dc2626', fontWeight: 'bold', fontSize: '11px', marginTop: '2px' }}>{diff}</div>
                                        ) : (
                                          <div style={{ color: '#16a34a', fontWeight: 'bold', fontSize: '11px', marginTop: '2px' }}>0</div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', justifyContent: 'center' }}>
                                    <div style={{
                                      flex: 1,
                                      height: '18px',
                                      backgroundColor: '#e0e0e0',
                                      borderRadius: '9px',
                                      overflow: 'hidden'
                                    }}>
                                      <div style={{
                                        height: '100%',
                                        width: `${entry.lotAllotment?.closedAt ? 100 : progressPercentage}%`,
                                        backgroundColor: entry.lotAllotment?.closedAt ? '#7f8c8d' : getProgressColor(progressPercentage),
                                        transition: 'width 0.3s ease',
                                        borderRadius: '9px'
                                      }} />
                                    </div>
                                    <span style={{ fontSize: '10px', fontWeight: '600', minWidth: '30px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                      {entry.lotAllotment?.closedAt ? 'Closed' : (
                                        <>
                                          {progressPercentage.toFixed(0)}%
                                          {hasActiveHoldStage && (
                                            <span style={{ color: '#d97706', fontWeight: '850', fontSize: '9px', textTransform: 'uppercase', marginTop: '2px', backgroundColor: '#fffbeb', border: '1px solid #fcd34d', padding: '1px 3px', borderRadius: '3px' }}>Hold</span>
                                          )}
                                        </>
                                      )}
                                    </span>
                                  </div>
                                  {hasPreviousInspections && (
                                    <button
                                      onClick={() => toggleExpand(entry.id)}
                                      style={{
                                        fontSize: '9px',
                                        padding: '2px 6px',
                                        marginTop: '3px',
                                        backgroundColor: 'transparent',
                                        color: '#4a90e2',
                                        border: '1px solid #4a90e2',
                                        borderRadius: '3px',
                                        cursor: 'pointer',
                                        display: 'block',
                                        width: '100%'
                                      }}
                                    >
                                      {expandedEntries[entry.id] ? '▲ Hide Details' : `▼ ${progress.previousInspections.length} Trip(s)`}
                                    </button>
                                  )}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'left', fontSize: '12px', color: '#1a1a1a' }}>
                                  {currentSupervisor ? (
                                    <span style={{
                                      color: '#111',
                                      fontWeight: '600',
                                      padding: '3px 4px',
                                      backgroundColor: '#e3f2fd',
                                      borderRadius: '3px',
                                      border: '1px solid #b3d7ff'
                                    }}>
                                      {currentSupervisor.username}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#999', fontStyle: 'italic' }}>Not assigned</span>
                                  )}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'left' }}>
                                  <select
                                    value={selectedSupervisors[entry.id] || ''}
                                    onChange={(e) => handleSupervisorChange(entry.id, Number(e.target.value))}
                                    disabled={!!entry.lotAllotment?.closedAt}
                                    style={{
                                      width: '100%',
                                      padding: '3px 4px',
                                      fontSize: '12px',
                                      border: '1px solid #999',
                                      borderRadius: '3px',
                                      backgroundColor: entry.lotAllotment?.closedAt ? '#f5f5f5' : (hasChanged ? '#fff3cd' : 'white'),
                                      color: entry.lotAllotment?.closedAt ? '#777' : '#1a1a1a',
                                      fontWeight: '500',
                                      cursor: entry.lotAllotment?.closedAt ? 'not-allowed' : 'default'
                                    }}
                                  >
                                    <option value="">-- Select --</option>
                                    {supervisors.map(supervisor => (
                                      <option key={supervisor.id} value={supervisor.id}>
                                        {supervisor.fullName || supervisor.username}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td style={{ border: '1px solid #000', padding: '4px', textAlign: 'left', minWidth: '180px', width: '180px' }}>
                                   <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', width: '100%', alignItems: 'stretch' }}>
                                     {(() => {
                                       const o = offeringCache[entry.id] || {};
                                        const pendingQueue = String(o.pendingManagerValueApprovalStatus || '').toLowerCase() === 'pending'
                                          ? normalizePendingManagerApprovalQueue(o)
                                          : [];
                                        const pendingDisputeCount = pendingQueue.filter((request: any) => {
                                          const data = request?.data || {};
                                          return data.disputeBaseRate !== undefined && data.disputeBaseRate !== null && data.disputeBaseRate !== '';
                                        }).length;
                                        const pendingRevisionCount = pendingQueue.filter((request: any) => {
                                          const data = request?.data || {};
                                          return (data.revisedHamali !== undefined && data.revisedHamali !== null && data.revisedHamali !== '')
                                            || (data.revisedLf !== undefined && data.revisedLf !== null && data.revisedLf !== '');
                                        }).length;
                                        const hasPendingDispute = pendingDisputeCount > 0;
                                        const hasPendingRevision = pendingRevisionCount > 0;

                                       return (
                                         <>
                                            {hasPendingDispute ? (
                                              <div style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: '3px', gridColumn: 'span 2' }}>
                                                <div style={{
                                                  fontSize: '9px',
                                                  padding: '4px 6px',
                                                  backgroundColor: '#ffebee',
                                                  color: '#c62828',
                                                  border: '1px solid #c62828',
                                                  borderRadius: '3px',
                                                  textAlign: 'center',
                                                  width: '100%',
                                                  fontWeight: '800'
                                                }}>
                                                  ⚖️ Dispute Pending
                                                </div>
                                                {user?.role === 'admin' && (
                                                  <button
                                                    onClick={() => handleOpenEditValues(entry, 'dispute')}
                                                    style={{
                                                      fontSize: '10px',
                                                      padding: '4px 8px',
                                                      backgroundColor: '#f39c12',
                                                      color: 'white',
                                                      border: 'none',
                                                      borderRadius: '3px',
                                                      cursor: 'pointer',
                                                      width: '100%',
                                                      fontWeight: '700'
                                                    }}
                                                  >
                                                    Update Dispute
                                                  </button>
                                                )}
                                              </div>
                                            ) : (
                                              <button
                                                onClick={() => handleOpenEditValues(entry, 'dispute')}
                                                style={{
                                                  fontSize: '10px',
                                                  padding: '4px 8px',
                                                  backgroundColor: '#e74c3c',
                                                  color: 'white',
                                                  border: 'none',
                                                  borderRadius: '3px',
                                                  cursor: 'pointer',
                                                  width: '100%',
                                                  fontWeight: '700'
                                                }}
                                              >
                                                ⚖️ Dispute Rate
                                              </button>
                                            )}

                                            {hasPendingRevision ? (
                                              <div style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: '3px', gridColumn: 'span 2' }}>
                                                <div style={{
                                                  fontSize: '9px',
                                                  padding: '4px 6px',
                                                  backgroundColor: '#f3e5f5',
                                                  color: '#6a1b9a',
                                                  border: '1px solid #6a1b9a',
                                                  borderRadius: '3px',
                                                  textAlign: 'center',
                                                  width: '100%',
                                                  fontWeight: '800'
                                                }}>
                                                  ⚙️ Revision Pending
                                                </div>
                                                {user?.role === 'admin' && (
                                                  <button
                                                    onClick={() => handleOpenEditValues(entry, 'hmlf')}
                                                    style={{
                                                      fontSize: '10px',
                                                      padding: '4px 8px',
                                                      backgroundColor: '#f39c12',
                                                      color: 'white',
                                                      border: 'none',
                                                      borderRadius: '3px',
                                                      cursor: 'pointer',
                                                      width: '100%',
                                                      fontWeight: '700'
                                                    }}
                                                  >
                                                    Update Revision
                                                  </button>
                                                )}
                                              </div>
                                            ) : (
                                              <button
                                                onClick={() => handleOpenEditValues(entry, 'hmlf')}
                                                style={{
                                                  fontSize: '10px',
                                                  padding: '4px 8px',
                                                  backgroundColor: '#8e44ad',
                                                  color: 'white',
                                                  border: 'none',
                                                  borderRadius: '3px',
                                                  cursor: 'pointer',
                                                  width: '100%',
                                                  fontWeight: '700'
                                                }}
                                              >
                                                ⚙️ Revise HM | LF
                                              </button>
                                            )}
                                         </>
                                       );
                                      })()}

                                     {(() => {
                                       const fr2Offering = offeringCache[entry.id] || {};
                                       const fr2Pending = String(fr2Offering.pendingManagerValueApprovalStatus2 || '').toLowerCase() === 'pending';
                                       const fr2Approved = String(fr2Offering.pendingManagerValueApprovalStatus2 || '').toLowerCase() === 'approved';
                                       const hasFr2 = fr2Offering.finalBaseRate2 != null && fr2Offering.finalBaseRate2 !== '';
                                       const fr2MissingLabels = getFr2MissingLabels(fr2Offering);
                                       if (!fr2Pending && !hasFr2) return null;
                                       return (
                                         <div style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: '3px', gridColumn: 'span 2' }}>
                                           {fr2Pending ? (
                                             <div style={{ fontSize: '9px', padding: '4px 6px', backgroundColor: '#ede9fe', color: '#6d28d9', border: '1px solid #6d28d9', borderRadius: '3px', textAlign: 'center', width: '100%', fontWeight: '800' }}>
                                               🟣 Final Rate 2 Pending Approval
                                             </div>
                                           ) : (
                                             <>
                                               <div style={{ fontSize: '9px', padding: '4px 6px', backgroundColor: '#f3e8ff', color: '#7c3aed', border: '1px solid #d8b4fe', borderRadius: '3px', textAlign: 'center', width: '100%', fontWeight: '800' }}>
                                                 🟣 FR2: Rs {fr2Offering.finalBaseRate2}{fr2Approved ? ' (Approved)' : ''}
                                               </div>
                                               {fr2MissingLabels.length > 0 && (
                                                 <div style={{ fontSize: '9px', padding: '4px 6px', backgroundColor: '#fff3cd', color: '#856404', border: '1px solid #ffeeba', borderRadius: '3px', textAlign: 'center', width: '100%', fontWeight: '800' }}>
                                                   ⚠️ Missing: {fr2MissingLabels.join(' | ')}
                                                 </div>
                                               )}
                                             </>
                                           )}
                                         </div>
                                       );
                                     })()}

                                     {(() => {
                                       if (!['admin', 'manager', 'ceo', 'owner', 'md'].includes(String(user?.role || '').toLowerCase())) return null;
                                       const fr2Offering = offeringCache[entry.id] || {};
                                       const fr2Pending = String(fr2Offering.pendingManagerValueApprovalStatus2 || '').toLowerCase() === 'pending';
                                       const hasFr2 = fr2Offering.finalBaseRate2 != null && fr2Offering.finalBaseRate2 !== '';
                                       const fr2Missing = getFr2MissingLabels(fr2Offering);
                                       const fr2LotClosed = !!entry.lotAllotment?.closedAt;
                                       if (!fr2LotClosed && !fr2Pending && !hasFr2) return null;
                                       return (
                                         <button
                                           onClick={() => openFr2Fill(entry.id)}
                                           style={{ fontSize: '10px', padding: '4px 8px', backgroundColor: '#7c3aed', color: 'white', border: 'none', borderRadius: '3px', cursor: 'pointer', width: '100%', fontWeight: '700', gridColumn: 'span 2' }}
                                         >
                                           {fr2Pending ? 'FR2 Pending' : (hasFr2 ? (fr2Missing.length > 0 ? 'Fill FR2' : 'Edit FR2') : 'Add FR2')}
                                         </button>
                                       );
                                     })()}

                                     <button
                                       onClick={() => handleReassign(entry.id)}
                                      disabled={!hasChanged || !!entry.lotAllotment?.closedAt}
                                      style={{
                                        fontSize: '10px',
                                        padding: '4px 8px',
                                        backgroundColor: (hasChanged && !entry.lotAllotment?.closedAt) ? '#FF9800' : '#ccc',
                                        color: 'white',
                                        border: 'none',
                                        borderRadius: '3px',
                                        cursor: (hasChanged && !entry.lotAllotment?.closedAt) ? 'pointer' : 'not-allowed',
                                        width: '100%',
                                        gridColumn: 'span 2'
                                      }}
                                    >
                                      {(hasChanged && !entry.lotAllotment?.closedAt) ? 'Reassign' : 'No Change'}
                                    </button>
                                    {progressPercentage > 0 && progressPercentage < 100 && !entry.lotAllotment?.closedAt && (
                                      <button
                                        onClick={() => {
                                          const progress = inspectionProgress[entry.id];
                                          if (!progress || progress.inspectedBags === 0) {
                                            showNotification('Cannot close lot with 0 inspected bags. At least one inspection trip is required.', 'error');
                                            return;
                                          }
                                          setClosingEntryId(entry.id);
                                          setIsCloseModalOpen(true);
                                        }}
                                        style={{
                                          fontSize: '10px',
                                          padding: '4px 8px',
                                          backgroundColor: '#f44336',
                                          color: 'white',
                                          border: 'none',
                                          borderRadius: '3px',
                                          cursor: 'pointer',
                                          width: '100%',
                                          gridColumn: 'span 2'
                                        }}
                                      >
                                        ❌ Close Lot ({progress?.remainingBags || 0} bags left)
                                      </button>
                                    )}
                                    {['admin', 'manager', 'ceo'].includes(user?.role) && !entry.lotAllotment?.closedAt && (() => {
                                      const prog = inspectionProgress[entry.id];
                                      if (!prog) return null;
                                      const trips = prog.previousInspections || [];
                                      if (trips.length === 0) return null;
                                      // Every row in the trips table must have its rate linked
                                      const hasUnlinked = trips.some((t: any) => !t.linkedPattiRate);
                                      if (hasUnlinked) return null;
                                      
                                      return (
                                        <button
                                          onClick={() => triggerCompleteLot(entry.id, entry.partyName)}
                                          style={{
                                            fontSize: '10px',
                                            padding: '4px 8px',
                                            backgroundColor: '#2e7d32',
                                            color: 'white',
                                            border: 'none',
                                            borderRadius: '3px',
                                            cursor: 'pointer',
                                            width: '100%',
                                            fontWeight: '700',
                                            gridColumn: 'span 2'
                                          }}
                                        >
                                          ✔️ Completed
                                        </button>
                                      );
                                    })()}
                                    {['admin', 'manager', 'ceo', 'owner', 'md'].includes(user?.role) && entry.lotAllotment?.closedAt && (
                                      <button
                                        onClick={() => triggerResumeLot(entry.id)}
                                        style={{
                                          fontSize: '10px',
                                          padding: '4px 8px',
                                          backgroundColor: '#ff9800',
                                          color: 'white',
                                          border: 'none',
                                          borderRadius: '3px',
                                          cursor: 'pointer',
                                          width: '100%',
                                          fontWeight: '700',
                                          gridColumn: 'span 2'
                                        }}
                                      >
                                        🔄 Resume Lot
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {expandedEntries[entry.id] && hasPreviousInspections && (
                                <tr>
                                  <td colSpan={13} style={{ padding: '12px', backgroundColor: '#fdf6f0', border: '1px solid #000' }}>
                                    <div style={{ fontSize: '13px', fontWeight: '800', marginBottom: '8px', color: '#1a237e', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                      <span>📋 Lorry Loaded ({progress.previousInspections.length}) — {progress.inspectedBags} of {progress.totalBags} bags inspected</span>
                                    </div>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', border: '1px solid #000', backgroundColor: '#ffffff' }}>
                                      <thead>
                                        <tr style={{ backgroundColor: '#f5f5f5', color: '#000', borderBottom: '1px solid #000' }}>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '4%' }}>#</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Date</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'left', width: '12%' }}>Lorry No</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>Bags</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>Moisture</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>Cutting</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>Bend</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'left', width: '10%' }}>By</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>Status</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Actions Link</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>LF</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Hamali</th>
                                          <th style={{ border: '1px solid #000', padding: '6px', fontWeight: '700', textAlign: 'center', width: '8%' }}>Dispute</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {progress.previousInspections.map((inspection, idx) => {
                                          const getValueWithFallback = (field: 'moisture' | 'cutting' | 'bend', currentIdx: number) => {
                                             // Get the current trip's lorry number for same-lorry fallback matching
                                             const currentLorry = (progress.previousInspections[currentIdx]?.lorryNumber || '').trim().toUpperCase();
                                             
                                             // Check if any previous trip (before currentIdx) has the same lorry number
                                             const hasSameLorryPrevious = progress.previousInspections.some((insp: any, i: number) => 
                                               i < currentIdx && (insp.lorryNumber || '').trim().toUpperCase() === currentLorry
                                             );
                                             
                                             // Helper to collect stages from an inspection
                                             const collectStages = (insp: any) => {
                                               const stgList = insp.samplingStages || {};
                                               const stagesToCheck: any[] = [];
                                               const balancedLotKey = Object.keys(stgList).find(key => key === 'balanced_lot' || key.startsWith('balanced_lot_hold_'));
                                               const balancedLotStage = balancedLotKey ? stgList[balancedLotKey] : null;
                                               if (balancedLotStage?.reportedBy) stagesToCheck.push(balancedLotStage);
                                               if (stgList.full_avg?.reportedBy) stagesToCheck.push(stgList.full_avg);
                                               if (stgList.half_lorry?.reportedBy) stagesToCheck.push(stgList.half_lorry);
                                               const nitKeys = Object.keys(stgList)
                                                 .filter(k => k.startsWith('nit_avg') && stgList[k]?.reportedBy)
                                                 .sort((a, b) => {
                                                   if (a === 'nit_avg') return -1;
                                                   if (b === 'nit_avg') return 1;
                                                   const numA = parseInt(a.replace('nit_avg_', '')) || 0;
                                                   const numB = parseInt(b.replace('nit_avg_', '')) || 0;
                                                   return numB - numA;
                                                 });
                                               nitKeys.forEach(k => stagesToCheck.push(stgList[k]));
                                               const lotAvgKey = Object.keys(stgList).find(key => key === 'lot_avg' || key.startsWith('lot_avg_hold_'));
                                               const lotAvgStage = lotAvgKey ? stgList[lotAvgKey] : null;
                                               if (lotAvgStage?.reportedBy) stagesToCheck.push(lotAvgStage);
                                               return stagesToCheck;
                                             };
                                             
                                             // Helper to extract non-zero value from a stage
                                             const extractNonZero = (stg: any) => {
                                               if (!stg) return null;
                                               if (field === 'moisture') {
                                                 if (stg.moistureRaw) return `${stg.moistureRaw}%`;
                                                 if (stg.moisture !== undefined && stg.moisture !== null && String(stg.moisture).trim() !== '' && String(stg.moisture).trim() !== '-') {
                                                   return `${stg.moisture}%`;
                                                 }
                                               } else if (field === 'cutting') {
                                                 if (stg.cutting1 !== undefined && stg.cutting1 !== null && String(stg.cutting1).trim() !== '' && String(stg.cutting1).trim() !== '-') {
                                                   const c1 = parseFloat(stg.cutting1);
                                                   const c2 = parseFloat(stg.cutting2) || 0;
                                                   if (!isNaN(c1) && c2 > 0) return `${isNaN(c1) || c1 === 0 ? 1 : c1}×${c2}`;
                                                 }
                                               } else if (field === 'bend') {
                                                 if (stg.bend1 !== undefined && stg.bend1 !== null && String(stg.bend1).trim() !== '' && String(stg.bend1).trim() !== '-') {
                                                   const b1 = parseFloat(stg.bend1);
                                                   const b2 = parseFloat(stg.bend2) || 0;
                                                   if (!isNaN(b1) && b2 > 0) return `${isNaN(b1) || b1 === 0 ? 1 : b1}×${b2}`;
                                                 }
                                               }
                                               return null;
                                             };
                                             
                                             // Helper to extract any value (even zero) for cutting/bend
                                             const extractAny = (stg: any) => {
                                               if (!stg) return null;
                                               if (field === 'cutting') {
                                                 if (stg.cutting1 !== undefined && stg.cutting1 !== null && String(stg.cutting1).trim() !== '' && String(stg.cutting1).trim() !== '-') {
                                                   const c1 = parseFloat(stg.cutting1);
                                                   const c2 = parseFloat(stg.cutting2) || 0;
                                                   return `${isNaN(c1) || c1 === 0 ? 1 : c1}×${c2}`;
                                                 }
                                               } else if (field === 'bend') {
                                                 if (stg.bend1 !== undefined && stg.bend1 !== null && String(stg.bend1).trim() !== '' && String(stg.bend1).trim() !== '-') {
                                                   const b1 = parseFloat(stg.bend1);
                                                   const b2 = parseFloat(stg.bend2) || 0;
                                                   return `${isNaN(b1) || b1 === 0 ? 1 : b1}×${b2}`;
                                                 }
                                               }
                                               return null;
                                             };
                                             
                                             // Pass 1: Non-zero values — same lorry first, then any if no same lorry exists
                                             for (let i = currentIdx; i >= 0; i--) {
                                               const insp = progress.previousInspections[i];
                                               if (!insp) continue;
                                               if (i !== currentIdx && hasSameLorryPrevious) {
                                                 const prevLorry = (insp.lorryNumber || '').trim().toUpperCase();
                                                 if (prevLorry !== currentLorry) continue;
                                               }
                                               for (const stg of collectStages(insp)) {
                                                 const val = extractNonZero(stg);
                                                 if (val) return val;
                                               }
                                             }
                                             
                                             // Pass 2: Any values (even zero) for cutting/bend — same lorry first, then any
                                             for (let i = currentIdx; i >= 0; i--) {
                                               const insp = progress.previousInspections[i];
                                               if (!insp) continue;
                                               if (i !== currentIdx && hasSameLorryPrevious) {
                                                 const prevLorry = (insp.lorryNumber || '').trim().toUpperCase();
                                                 if (prevLorry !== currentLorry) continue;
                                               }
                                               for (const stg of collectStages(insp)) {
                                                 const val = extractAny(stg);
                                                 if (val) return val;
                                               }
                                             }
                                             return '-';
                                          };

                                          const moistureVal = getValueWithFallback('moisture', idx);
                                          const cuttingVal = getValueWithFallback('cutting', idx);
                                          const bendVal = getValueWithFallback('bend', idx);
                                          const o = offeringCache[entry.id] || {};
                                          const stages = inspection.samplingStages || {};
                                          // Calculate trip-level smell highlighting (ignore balanced lot smell on outer trip row)
                                          let hasTripSmell = false;
                                          let tripSmellType = '';
                                          if (stages) {
                                            for (const [key, stageObj] of Object.entries(stages) as any[]) {
                                              if (key.toLowerCase().includes('balanced_lot')) continue;
                                              if (stageObj && (stageObj.smellHas === true || String(stageObj.smellHas).trim().toUpperCase() === 'YES')) {
                                                hasTripSmell = true;
                                                const typeNormalized = String(stageObj.smellType || '').trim().toUpperCase();
                                                if (typeNormalized === 'DARK') {
                                                  tripSmellType = 'DARK';
                                                } else if (typeNormalized === 'MEDIUM' && tripSmellType !== 'DARK') {
                                                  tripSmellType = 'MEDIUM';
                                                } else if (typeNormalized === 'LIGHT' && tripSmellType !== 'DARK' && tripSmellType !== 'MEDIUM') {
                                                  tripSmellType = 'LIGHT';
                                                }
                                              }
                                            }
                                          }

                                           let rowStyle: React.CSSProperties = { borderBottom: '1px solid #000' };
                                           if (hasTripSmell) {
                                             if (tripSmellType === 'DARK') {
                                               rowStyle.backgroundColor = '#b91c1c';
                                               rowStyle.color = '#ffffff';
                                             } else if (tripSmellType === 'MEDIUM') {
                                               rowStyle.backgroundColor = '#fca5a5';
                                               rowStyle.color = '#1a1a1a';
                                             } else if (tripSmellType === 'LIGHT') {
                                               rowStyle.backgroundColor = '#fee2e2';
                                               rowStyle.color = '#1a1a1a';
                                             } else {
                                               rowStyle.backgroundColor = '#fee2e2';
                                               rowStyle.color = '#1a1a1a';
                                             }
                                           }

                                          return (
                                            <tr key={inspection.id} style={rowStyle}>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '600' }}>{idx + 1}</td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>
                                                {new Date(inspection.inspectionDate).toLocaleDateString('en-GB')}
                                              </td>
                                              <td style={{ border: '1px solid #000', padding: '6px', fontWeight: '700' }}>
                                                <span
                                                  onClick={() => setSelectedLorryForComparison({ lorryNumber: inspection.lorryNumber, previousInspections: [inspection], lotAllotment: entry.lotAllotment, singleLorryMode: true, loadNumber: idx + 1 })}
                                                  style={{ color: tripSmellType === 'DARK' ? '#ffffff' : '#1565c0', textDecoration: 'underline', cursor: 'pointer' }}
                                                >
                                                  {inspection.lorryNumber?.toUpperCase()}
                                                </span>
                                              </td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '600' }}>{getApprovedFullAvgBags(stages, inspection.bags) || '-'}</td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '600', color: tripSmellType === 'DARK' ? '#ffffff' : '#000000' }}>{moistureVal}</td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '600' }}>{cuttingVal}</td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '600' }}>{bendVal}</td>
                                              <td style={{ border: '1px solid #000', padding: '6px' }}>{inspection.reportedBy?.username || '-'}</td>
                                              <td style={{ 
                                                border: '1px solid #000', 
                                                padding: '6px', 
                                                textAlign: 'center', 
                                                fontWeight: '700', 
                                                color: (() => {
                                                  const stages = inspection.samplingStages || {};
                                                  const isDark = tripSmellType === 'DARK';
                                                  if (stages.balanced_lot?.approvalStatus === 'approved') return isDark ? '#a5d6a7' : '#2e7d32'; // Pass
                                                  if (stages.balanced_lot?.approvalStatus === 'pending') return isDark ? '#ffe082' : '#f39c12'; // Pending
                                                  if (stages.full_avg?.approvalStatus === 'approved') return isDark ? '#a5d6a7' : '#2e7d32'; // Pass
                                                  if (stages.full_avg?.approvalStatus === 'pending') return isDark ? '#ffe082' : '#f39c12'; // Pending
                                                  if (stages.half_lorry?.approvalStatus === 'approved') return isDark ? '#90caf9' : '#1565c0'; // Approved stage
                                                  if (stages.half_lorry?.approvalStatus === 'pending') return isDark ? '#ffe082' : '#f39c12'; // Pending
                                                  
                                                  // Check all nit keys
                                                  const nitKeys = Object.keys(stages)
                                                    .filter(k => k.startsWith('nit_avg'))
                                                    .sort((a, b) => {
                                                      if (a === 'nit_avg') return -1;
                                                      if (b === 'nit_avg') return 1;
                                                      const numA = parseInt(a.replace('nit_avg_', '')) || 0;
                                                      const numB = parseInt(b.replace('nit_avg_', '')) || 0;
                                                      return numB - numA;
                                                    });
                                                  for (const key of nitKeys) {
                                                    if (stages[key]?.approvalStatus === 'approved') return '#1565c0';
                                                    if (stages[key]?.approvalStatus === 'pending') return '#f39c12';
                                                  }

                                                  if (stages.lot_avg?.approvalStatus === 'approved') return '#1565c0'; // Approved stage
                                                  if (stages.lot_avg?.approvalStatus === 'pending') return '#f39c12'; // Pending
                                                  return '#64748b';
                                                })()
                                              }}>
                                                {(() => {
                                                  const stages = inspection.samplingStages || {};
                                                  if (stages.balanced_lot?.approvalStatus === 'approved') return 'Pass';
                                                  if (stages.balanced_lot?.approvalStatus === 'pending') return 'Pending: Balanced Lot';
                                                  if (stages.full_avg?.approvalStatus === 'approved') return 'Pass';
                                                  if (stages.full_avg?.approvalStatus === 'pending') return 'Pending: Full Lorry';
                                                  if (stages.half_lorry?.approvalStatus === 'approved') return 'Approved: Half Lorry';
                                                  if (stages.half_lorry?.approvalStatus === 'pending') return 'Pending: Half Lorry';
                                                  
                                                  // Check all nit keys
                                                  const nitKeys = Object.keys(stages)
                                                    .filter(k => k.startsWith('nit_avg'))
                                                    .sort((a, b) => {
                                                      if (a === 'nit_avg') return -1;
                                                      if (b === 'nit_avg') return 1;
                                                      const numA = parseInt(a.replace('nit_avg_', '')) || 0;
                                                      const numB = parseInt(b.replace('nit_avg_', '')) || 0;
                                                      return numA - numB;
                                                    });
                                                  for (const key of nitKeys) {
                                                    if (stages[key]?.approvalStatus === 'approved') {
                                                      const idx = nitKeys.indexOf(key);
                                                      return idx === 0 ? 'Approved: Nit Avg' : `Approved: Nit Avg ${idx + 1}`;
                                                    }
                                                    if (stages[key]?.approvalStatus === 'pending') {
                                                      const idx = nitKeys.indexOf(key);
                                                      return idx === 0 ? 'Pending: Nit Avg' : `Pending: Nit Avg ${idx + 1}`;
                                                    }
                                                  }

                                               if (stages.lot_avg?.approvalStatus === 'approved') return 'Approved: Lot Avg';
                                                  if (stages.lot_avg?.approvalStatus === 'pending') return 'Pending: Lot Avg';
                                                  return 'Pending';
                                                })()}
                                              </td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>
                                                {inspection.linkedPattiRate ? (
                                                  <button
                                                    onClick={() => {
                                                      setTargetLorryTripId(inspection.id);
                                                      openDetailEntry(entry);
                                                    }}
                                                    style={{
                                                      background: '#e8f5e9',
                                                      border: '1px solid #c8e6c9',
                                                      color: '#2e7d32',
                                                      fontWeight: 'bold',
                                                      cursor: 'pointer',
                                                      padding: '3px 8px',
                                                      fontSize: '10px',
                                                      borderRadius: '4px',
                                                      display: 'inline-flex',
                                                      alignItems: 'center',
                                                      gap: '3px'
                                                    }}
                                                  >
                                                    ✅ Completed
                                                  </button>
                                                ) : (
                                                  <span
                                                    onClick={() => {
                                                      setTargetLorryTripId(inspection.id);
                                                      openDetailEntry(entry);
                                                    }}
                                                    style={{ color: '#1565c0', textDecoration: 'underline', cursor: 'pointer', fontWeight: 'bold' }}
                                                  >
                                                    Add Final Rate
                                                  </span>
                                                )}
                                              </td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>
                                                {inspection.lorryFreight?.status === 'done' || (inspection.lorryFreight && inspection.lorryFreight.totalPayable !== undefined) ? (
                                                  <button
                                                    onClick={() => handleOpenLorryFreightModal(entry, inspection)}
                                                    style={{
                                                      background: '#e8f5e9',
                                                      border: '1px solid #c8e6c9',
                                                      color: '#2e7d32',
                                                      fontWeight: 'bold',
                                                      cursor: 'pointer',
                                                      padding: '3px 8px',
                                                      fontSize: '11px',
                                                      borderRadius: '4px',
                                                      display: 'inline-flex',
                                                      alignItems: 'center',
                                                      gap: '3px'
                                                    }}
                                                    title={`Total LF Paid: Rs ${Number(inspection.lorryFreight?.totalPayable || 0).toLocaleString('en-IN')} (Click to view/edit)`}
                                                  >
                                                    ✅ Done
                                                  </button>
                                                ) : (
                                                  <span
                                                    onClick={() => handleOpenLorryFreightModal(entry, inspection)}
                                                    style={{ color: '#1565c0', textDecoration: 'underline', cursor: 'pointer', fontWeight: 'bold', fontSize: '11px' }}
                                                  >
                                                    Payment
                                                  </span>
                                                )}
                                              </td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>
                                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'center' }}>
                                                  <label style={{ display: 'flex', alignItems: 'center', gap: '2px', cursor: 'pointer' }}>
                                                    <input
                                                      type="radio"
                                                      name={`hamali-${entry.id}`}
                                                      checked={o.hamaliEnabled === true}
                                                      onChange={() => handleHamaliToggle(entry, true)}
                                                    /> Yes
                                                  </label>
                                                  <label style={{ display: 'flex', alignItems: 'center', gap: '2px', cursor: 'pointer' }}>
                                                    <input
                                                      type="radio"
                                                      name={`hamali-${entry.id}`}
                                                      checked={o.hamaliEnabled === false || o.hamaliEnabled === undefined || o.hamaliEnabled === null}
                                                      onChange={() => handleHamaliToggle(entry, false)}
                                                    /> No
                                                  </label>
                                                </div>
                                              </td>
                                              <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>
                                                <span
                                                  onClick={() => handleOpenEditValues(entry, 'dispute')}
                                                  style={{ color: '#1565c0', textDecoration: 'underline', cursor: 'pointer', fontWeight: 'bold' }}
                                                >
                                                  Settle
                                                </span>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Pagination */}
      {Math.ceil(totalEntries / pageSize) > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginTop: '12px', alignItems: 'center', marginBottom: '12px' }}>
          <button onClick={() => setCurrentPage(1)} disabled={currentPage === 1} style={{ padding: '6px 12px', border: '1px solid #ddd', borderRadius: '4px', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', background: currentPage === 1 ? '#f5f5f5' : 'white' }}>First</button>
          <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} style={{ padding: '6px 12px', border: '1px solid #ddd', borderRadius: '4px', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', background: currentPage === 1 ? '#f5f5f5' : 'white' }}>Prev</button>
          <span style={{ padding: '6px 12px', fontSize: '13px', color: '#666' }}>Page {currentPage} of {Math.ceil(totalEntries / pageSize)} ({totalEntries} total)</span>
          <button onClick={() => setCurrentPage(p => Math.min(Math.ceil(totalEntries / pageSize), p + 1))} disabled={currentPage === Math.ceil(totalEntries / pageSize)} style={{ padding: '6px 12px', border: '1px solid #ddd', borderRadius: '4px', cursor: currentPage === Math.ceil(totalEntries / pageSize) ? 'not-allowed' : 'pointer', background: currentPage === Math.ceil(totalEntries / pageSize) ? '#f5f5f5' : 'white' }}>Next</button>
          <button onClick={() => setCurrentPage(Math.ceil(totalEntries / pageSize))} disabled={currentPage === Math.ceil(totalEntries / pageSize)} style={{ padding: '6px 12px', border: '1px solid #ddd', borderRadius: '4px', cursor: currentPage === Math.ceil(totalEntries / pageSize) ? 'not-allowed' : 'pointer', background: currentPage === Math.ceil(totalEntries / pageSize) ? '#f5f5f5' : 'white' }}>Last</button>
        </div>
      )}

      {/* Edit Dispute / HM-LF Modal */}
      {editValuesEntry && (() => {
        const o = offeringCache[editValuesEntry.id] || {};
        const origHamaliVal = o.hamali !== undefined && o.hamali !== null && o.hamali !== '' ? formatDecimal(o.hamali) : '';
        const origHamaliUnit = o.hamaliUnit === 'per_quintal' ? '/Qtl' : '/Bag';
        const hasRevisedHamali = o.revisedHamali !== undefined && o.revisedHamali !== null && o.revisedHamali !== '';
        const revisedHamaliVal = hasRevisedHamali ? formatDecimal(o.revisedHamali) : '';
        const revisedHamaliText = revisedHamaliVal ? ` | Revised: ₹${revisedHamaliVal}${origHamaliUnit}` : '';
        const origHamaliText = origHamaliVal ? ` (Original: ₹${origHamaliVal}${origHamaliUnit}${revisedHamaliText})` : '';

        const origLfVal = o.lf !== undefined && o.lf !== null && o.lf !== '' ? formatDecimal(o.lf) : '';
        const origLfUnit = o.lfUnit === 'per_quintal' ? '/Qtl' : '/Bag';
        const hasRevisedLf = o.revisedLf !== undefined && o.revisedLf !== null && o.revisedLf !== '';
        const revisedLfVal = hasRevisedLf ? formatDecimal(o.revisedLf) : '';
        const revisedLfText = revisedLfVal ? ` | Revised: ₹${revisedLfVal}${origLfUnit}` : '';
        const origLfText = origLfVal ? ` (Original: ₹${origLfVal}${origLfUnit}${revisedLfText})` : '';

        const isDisputeMode = editMode === 'dispute';
        return (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
            <div style={{ backgroundColor: 'white', padding: '24px', borderRadius: '12px', width: '90%', maxWidth: '450px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
              {editMode === 'dispute' ? (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', padding: '10px', marginBottom: '14px', textAlign: 'center' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#dc2626' }}>⚖️ Dispute Rate Entry</span>
                </div>
              ) : (
                <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '6px', padding: '10px', marginBottom: '14px', textAlign: 'center' }}>
                  <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#7c3aed' }}>⚙️ Revised HM | LF Rate Entry</span>
                </div>
              )}

              <div style={{ background: '#f8f9fa', padding: '6px 10px', borderRadius: '4px', marginBottom: '12px', fontSize: '11px', textAlign: 'center' }}>
                Bags: <b>{editValuesEntry.bags}</b> | Variety: <b>{editValuesEntry.variety}</b> | Location: <b>{editValuesEntry.location}</b>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '16px' }}>
                {isDisputeMode ? (
                  <>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Dispute Rate</label>
                      <input type="number" step="0.01" value={editValuesData.disputeBaseRate}
                        onChange={e => setEditValuesData({ ...editValuesData, disputeBaseRate: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Type</label>
                      <select value={editValuesData.disputeBaseRateType} onChange={e => setEditValuesData({ ...editValuesData, disputeBaseRateType: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }}>
                        <option value="PD_LOOSE">PD/Loose</option>
                        <option value="PD_WB">PD/WB</option>
                        <option value="MD_WB">MD/WB</option>
                        <option value="MD_LOOSE">MD/Loose</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Sute</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input type="number" step="0.01" value={editValuesData.sute}
                          onChange={e => setEditValuesData({ ...editValuesData, sute: e.target.value })}
                          style={{ flex: 1, padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', minWidth: 0 }} />
                        <select value={editValuesData.suteUnit} onChange={e => setEditValuesData({ ...editValuesData, suteUnit: e.target.value })}
                          style={{ padding: '8px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', minWidth: '80px' }}>
                          <option value="per_bag">/Bag</option>
                          <option value="per_ton">/Ton</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Moisture %</label>
                      <input type="number" step="0.01" value={editValuesData.moistureValue}
                        onChange={e => setEditValuesData({ ...editValuesData, moistureValue: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }} />
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Hamali & LF Option</label>
                      <select value={editValuesData.revisedRateOption} onChange={e => setEditValuesData({ ...editValuesData, revisedRateOption: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }}>
                        <option value="final">Use Final Rate Hamali & LF</option>
                        <option value="dispute">Use Existing Revised Rate</option>
                      </select>
                    </div>
                    {editValuesData.revisedRateOption === 'dispute' && (() => {
                      const offering = editValuesEntry ? (offeringCache[editValuesEntry.id] || {}) : {};
                      const pendingQueue = String(offering.pendingManagerValueApprovalStatus || '').toLowerCase() === 'pending'
                        ? normalizePendingManagerApprovalQueue(offering)
                        : [];
                      const pendingRevisions = pendingQueue.filter((request: any) => {
                        const data = request?.data || {};
                        return (data.revisedHamali !== undefined && data.revisedHamali !== null && data.revisedHamali !== '')
                          || (data.revisedLf !== undefined && data.revisedLf !== null && data.revisedLf !== '');
                      });
                      
                      const approvedRevisions = Array.isArray(offering.disputeVersions)
                        ? offering.disputeVersions.filter((v: any) => v.type === 'revision' || (!v.type && ((v.revisedHamali !== undefined && v.revisedHamali !== null && v.revisedHamali !== '') || (v.revisedLf !== undefined && v.revisedLf !== null && v.revisedLf !== ''))))
                        : [];
                      const hasLegacyRevision = (approvedRevisions.length === 0 && 
                        ((offering.revisedHamali !== undefined && offering.revisedHamali !== null && offering.revisedHamali !== '') ||
                         (offering.revisedLf !== undefined && offering.revisedLf !== null && offering.revisedLf !== '')));
                      const legacyRevision = hasLegacyRevision ? [{ id: 'legacy-revision', revisedHamali: offering.revisedHamali, hamaliUnit: offering.hamaliUnit, revisedLf: offering.revisedLf, lfUnit: offering.lfUnit }] : [];
                      const allApprovedRevisions = [...approvedRevisions, ...legacyRevision];

                      const totalRevisions = allApprovedRevisions.length + pendingRevisions.length;

                      if (totalRevisions === 0) {
                        return (
                          <div style={{ fontSize: '11px', color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', padding: '8px 10px' }}>
                            No revised Hamali & LF rates exist yet for this lot. Please add a revised rate first.
                          </div>
                        );
                      }

                      return (
                        <div>
                          <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Select Revised Rate</label>
                          <select
                            value={editValuesData.linkedRevisionId || ''}
                            onChange={e => setEditValuesData({ ...editValuesData, linkedRevisionId: e.target.value })}
                            style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }}
                          >
                            <option value="">-- Select Revision --</option>
                            {allApprovedRevisions.map((rev: any, index: number) => {
                              const hVal = rev.revisedHamali || offering.revisedHamali || offering.hamali;
                              const hUnit = rev.hamaliUnit || offering.hamaliUnit || 'per_bag';
                              const lfVal = rev.revisedLf || offering.revisedLf || offering.lf;
                              const lfUnit = rev.lfUnit || offering.lfUnit || 'per_bag';
                              const labelText = `Revision ${index + 1} (Approved): Hamali ${hVal}/${hUnit === 'per_quintal' ? 'Qtl' : 'Bag'}, LF ${lfVal}/${lfUnit === 'per_quintal' ? 'Qtl' : 'Bag'}`;
                              return (
                                <option key={`approved-rev-${rev.id || index}`} value={rev.id || `approved-rev-${index}`}>
                                  {labelText}
                                </option>
                              );
                            })}
                            {pendingRevisions.map((request: any, index: number) => {
                              const data = request?.data || {};
                              const displayNum = allApprovedRevisions.length + index + 1;
                              const hVal = data.revisedHamali || offering.hamali;
                              const hUnit = data.hamaliUnit || offering.hamaliUnit || 'per_bag';
                              const lfVal = data.revisedLf || offering.lf;
                              const lfUnit = data.lfUnit || offering.lfUnit || 'per_bag';
                              const labelText = `Revision ${displayNum} (Pending): Hamali ${hVal}/${hUnit === 'per_quintal' ? 'Qtl' : 'Bag'}, LF ${lfVal}/${lfUnit === 'per_quintal' ? 'Qtl' : 'Bag'}`;
                              return (
                                <option key={`pending-rev-${request.id || index}`} value={request.id}>
                                  {labelText}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      );
                    })()}
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Dispute Reason</label>
                      <input type="text" placeholder="Enter reason for dispute" value={editValuesData.disputeReason || ''}
                        onChange={e => setEditValuesData({ ...editValuesData, disputeReason: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }} />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Revised Hamali{origHamaliText}</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input type="number" step="0.01" value={editValuesData.revisedHamali}
                          onChange={e => setEditValuesData({ ...editValuesData, revisedHamali: e.target.value })}
                          style={{ flex: 1, padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', minWidth: 0 }} />
                        <select value={editValuesData.hamaliUnit} onChange={e => setEditValuesData({ ...editValuesData, hamaliUnit: e.target.value })}
                          style={{ padding: '8px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', minWidth: '80px' }}>
                          <option value="per_bag">/Bag</option>
                          <option value="per_quintal">/Qtl</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Revised LF{origLfText}</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input type="number" step="0.01" value={editValuesData.revisedLf}
                          onChange={e => setEditValuesData({ ...editValuesData, revisedLf: e.target.value })}
                          style={{ flex: 1, padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', minWidth: 0 }} />
                        <select value={editValuesData.lfUnit} onChange={e => setEditValuesData({ ...editValuesData, lfUnit: e.target.value })}
                          style={{ padding: '8px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', minWidth: '80px' }}>
                          <option value="per_bag">/Bag</option>
                          <option value="per_quintal">/Qtl</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Rate Target</label>
                      <select value={editValuesData.revisedRateOption} onChange={e => setEditValuesData({ ...editValuesData, revisedRateOption: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }}>
                        <option value="final">Add for Final Rate</option>
                        <option value="dispute">Add for Dispute</option>
                      </select>
                    </div>
                    {editValuesData.revisedRateOption === 'dispute' && (() => {
                      const offering = editValuesEntry ? (offeringCache[editValuesEntry.id] || {}) : {};
                      const pendingDisputes = getPendingDisputeRequests(offering);
                      
                      const approvedDisputes = Array.isArray(offering.disputeVersions)
                        ? offering.disputeVersions.filter((v: any) => v.type === 'dispute' || (!v.type && v.disputeBaseRate !== undefined && v.disputeBaseRate !== null && v.disputeBaseRate !== ''))
                        : [];
                      const hasLegacyApproved = approvedDisputes.length === 0 && (offering.disputeBaseRate !== undefined && offering.disputeBaseRate !== null && offering.disputeBaseRate !== '');
                      const legacyApprovedDisputes = hasLegacyApproved
                        ? [{ id: 'legacy-approved', disputeBaseRate: offering.disputeBaseRate, disputeBaseRateType: offering.disputeBaseRateType || 'PD/WB' }]
                        : [];
                      const allApprovedDisputes = [...approvedDisputes, ...legacyApprovedDisputes];

                      const totalDisputes = allApprovedDisputes.length + pendingDisputes.length;

                      if (totalDisputes === 0) {
                        return (
                          <div style={{ fontSize: '11px', color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', padding: '8px 10px' }}>
                            No dispute exists yet for this lot. Please add a dispute rate first.
                          </div>
                        );
                      }

                      if (totalDisputes === 1) {
                        const single = allApprovedDisputes.length === 1 ? allApprovedDisputes[0] : pendingDisputes[0].data;
                        const rateVal = single.disputeBaseRate || single.data?.disputeBaseRate;
                        const typeVal = single.disputeBaseRateType || single.data?.disputeBaseRateType || 'PD/WB';
                        return (
                          <div style={{ fontSize: '11px', color: '#475569', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '8px 10px' }}>
                            Will apply to current dispute {rateVal} ({typeVal})
                          </div>
                        );
                      }

                      return (
                        <div>
                          <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px', color: '#334155' }}>Select Dispute</label>
                          <select
                            value={editValuesData.linkedDisputeRequestId || ''}
                            onChange={e => setEditValuesData({ ...editValuesData, linkedDisputeRequestId: e.target.value })}
                            style={{ width: '100%', padding: '8px 10px', fontSize: '13px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box' }}
                          >
                            <option value="">-- Select Dispute --</option>
                            {allApprovedDisputes.map((disp: any, index: number) => (
                              <option key={`approved-${disp.id || index}`} value={disp.id || `approved-${index}`}>
                                {`Dispute ${index + 1} (Approved): ${disp.disputeBaseRate} (${disp.disputeBaseRateType || 'PD/WB'})`}
                              </option>
                            ))}
                            {pendingDisputes.map((request: any, index: number) => {
                              const data = request?.data || {};
                              const displayNum = allApprovedDisputes.length + index + 1;
                              return (
                                <option key={`pending-${request.id || index}`} value={request.id}>
                                  {`Dispute ${displayNum} (Pending): ${data.disputeBaseRate} (${data.disputeBaseRateType || 'PD/WB'})`}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid #eee', paddingTop: '10px', marginTop: '14px' }}>
                <button onClick={() => { setEditValuesEntry(null); setEditMode(null); }} disabled={isSavingValues}
                  style={{ padding: '6px 14px', border: '1px solid #ddd', borderRadius: '4px', background: 'white', cursor: 'pointer', fontSize: '12px' }}>Cancel</button>
                <button onClick={handleSaveEditValues} disabled={isSavingValues}
                  style={{ padding: '6px 18px', border: 'none', borderRadius: '4px', background: isSavingValues ? '#95a5a6' : '#27ae60', color: 'white', fontWeight: 700, cursor: isSavingValues ? 'not-allowed' : 'pointer', fontSize: '12px' }}>
                  {isSavingValues ? 'Saving...' : 'Save Values'}
                </button>
              </div>
            </div>
          </div>
        ); })()}
      {closingEntryId && (
        <ConfirmationModal
          isOpen={isCloseModalOpen}
          title="Close Lot Early"
          message={`Are you sure you want to close this lot?\n\nParty: ${entries.find(e => e.id === closingEntryId)?.partyName || 'Unknown'}\nAllotted: ${inspectionProgress[closingEntryId]?.totalBags || 0} bags\nInspected: ${inspectionProgress[closingEntryId]?.inspectedBags || 0} bags\nRemaining (not sent): ${inspectionProgress[closingEntryId]?.remainingBags || 0} bags\n\nThe inspected bags will proceed to inventory, and the remaining bags will be marked as not received.`}
          type="confirm"
          showInput={true}
          inputPlaceholder="Reason for closing lot (optional)..."
          confirmText="Close Lot"
          cancelText="Cancel"
          onConfirm={(reason) => {
            handleCloseLot(closingEntryId, reason);
          }}
          onCancel={() => {
            setIsCloseModalOpen(false);
            setClosingEntryId(null);
          }}
        />
      )}
      {/* FR2 Prompt - Ask if user wants to add Final Rate 2 */}
      {resumingEntryId && showFR2Prompt && !isResumeModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
          <div style={{ background: 'white', borderRadius: '12px', padding: '24px', maxWidth: '400px', width: '90%', boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '18px', color: '#1a237e' }}>Add Final Rate 2?</h3>
            <p style={{ margin: '0 0 20px 0', fontSize: '14px', color: '#555', lineHeight: '1.5' }}>
              Do you want to add a <strong>Final Rate 2</strong> for this lot before resuming? You can adjust the values from the existing final rate.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button onClick={() => { setShowFR2Prompt(false); setIsResumeModalOpen(true); }}
                style={{ padding: '8px 16px', background: '#f5f5f5', border: '1px solid #ddd', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '14px' }}>
                No, Skip
              </button>
              <button onClick={() => { setShowFR2Prompt(false); setShowFR2Form(true); }}
                style={{ padding: '8px 16px', background: '#1a237e', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '14px' }}>
                Yes, Add FR2
              </button>
            </div>
          </div>
        </div>
      )}
      {/* FR2 Editor Form */}
      {(resumingEntryId || fr2StandaloneEntryId) && showFR2Form && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
          <div style={{ background: 'white', borderRadius: '12px', padding: '24px', maxWidth: '500px', width: '95%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,0.2)' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '18px', color: '#1a237e' }}>✏️ Final Rate 2</h3>
            <p style={{ margin: '0 0 16px 0', fontSize: '12px', color: '#888' }}>Values pre-filled from existing Final Rate. Edit as needed.</p>
            {fr2FormMissingLabels.length > 0 && (
              <div style={{ marginBottom: '10px', padding: '6px 8px', borderRadius: '6px', background: '#fff3cd', border: '1px solid #ffeeba', color: '#856404', fontSize: '11px', fontWeight: 700 }}>
                ⚠️ Missing FR2 values: {fr2FormMissingLabels.join(' | ')}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Final Rate 2</label>
                <input type="number" step="any" value={fr2Data.finalBaseRate2} onChange={e => setFr2Data({...fr2Data, finalBaseRate2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('finalBaseRate2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('finalBaseRate2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Sute 2</label>
                <input type="number" step="any" value={fr2Data.finalSute2} onChange={e => setFr2Data({...fr2Data, finalSute2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('finalSute2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('finalSute2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Hamali 2</label>
                <input type="number" step="any" value={fr2Data.hamali2} onChange={e => setFr2Data({...fr2Data, hamali2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('hamali2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('hamali2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Brokerage 2</label>
                <input type="number" step="any" value={fr2Data.brokerage2} onChange={e => setFr2Data({...fr2Data, brokerage2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('brokerage2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('brokerage2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>LF 2</label>
                <input type="number" step="any" value={fr2Data.lf2} onChange={e => setFr2Data({...fr2Data, lf2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('lf2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('lf2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>EGB Value 2</label>
                <input type="number" step="any" value={fr2Data.egbValue2} onChange={e => setFr2Data({...fr2Data, egbValue2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>CD Value 2</label>
                <input type="number" step="any" value={fr2Data.cdValue2} onChange={e => setFr2Data({...fr2Data, cdValue2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('cdValue2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('cdValue2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Bank Loan 2</label>
                <input type="number" step="any" value={fr2Data.bankLoanValue2} onChange={e => setFr2Data({...fr2Data, bankLoanValue2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: fr2FormMissing('bankLoanValue2') ? '1.5px solid #f5c542' : '1px solid #ccc', background: fr2FormMissing('bankLoanValue2') ? '#fffdf3' : '#fff', borderRadius: '4px', fontSize: '13px' }} />
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Payment Days 2</label>
                <input type="number" step="any" value={fr2Data.paymentConditionValue2} onChange={e => setFr2Data({...fr2Data, paymentConditionValue2: e.target.value})}
                  style={{ width: '100%', padding: '5px 8px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px' }} />
              </div>
            </div>
            <div style={{ marginTop: '10px' }}>
              <label style={{ fontSize: '11px', fontWeight: 700, color: '#555', display: 'block', marginBottom: '3px' }}>Final Remarks 2</label>
              <textarea value={fr2Data.finalRemarks2} onChange={e => setFr2Data({...fr2Data, finalRemarks2: e.target.value})}
                style={{ width: '100%', padding: '5px 8px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', minHeight: '50px', resize: 'vertical' }} />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '16px', borderTop: '1px solid #eee', paddingTop: '14px' }}>
              <button onClick={() => { setShowFR2Form(false); setResumingEntryId(null); setFr2StandaloneEntryId(null); }}
                disabled={isSavingFR2}
                style={{ padding: '8px 16px', background: '#f5f5f5', border: '1px solid #ddd', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '14px', opacity: isSavingFR2 ? 0.6 : 1 }}>
                Cancel
              </button>
              <button onClick={async () => {
                setIsSavingFR2(true);
                try {
                  const fr2EntryId = resumingEntryId || fr2StandaloneEntryId;
                  if (!fr2EntryId) {
                    setShowFR2Form(false);
                    setResumingEntryId(null);
                    setFr2StandaloneEntryId(null);
                    return;
                  }
                  const token = localStorage.getItem('token');
                  const fr2Res = await axios.post(`${API_URL}/sample-entries/${fr2EntryId}/final-rate-2`, fr2Data, {
                    headers: { Authorization: `Bearer ${token}` }
                  });
                  const fr2Msg = (fr2Res.data as any)?.message || 'Final Rate 2 saved successfully';
                  const fr2MissingResp = (fr2Res.data as any)?.missingFields;
                  showNotification(
                    fr2MissingResp && fr2MissingResp.length > 0 ? `${fr2Msg} — Missing: ${fr2MissingResp.join(' | ')}` : fr2Msg,
                    fr2MissingResp && fr2MissingResp.length > 0 ? 'warning' : 'success'
                  );
                  setShowFR2Form(false);
                  if (fr2StandaloneEntryId) {
                    setFr2StandaloneEntryId(null);
                    loadEntries();
                  } else {
                    setIsResumeModalOpen(true);
                  }
                } catch (error: any) {
                  showNotification(error.response?.data?.error || 'Failed to save Final Rate 2', 'error');
                } finally {
                  setIsSavingFR2(false);
                }
              }}
                disabled={isSavingFR2}
                style={{ padding: '8px 16px', background: isSavingFR2 ? '#999' : '#1a237e', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '14px' }}>
                {isSavingFR2 ? 'Saving...' : (fr2StandaloneEntryId ? 'Save FR2' : 'Save & Resume Lot')}
              </button>
            </div>
          </div>
        </div>
      )}
      {completingEntryId && (
        <ConfirmationModal
          isOpen={isCompleteModalOpen}
          title="Complete Lot Manually"
          message={`Are you sure you want to mark this lot as COMPLETED?\n\nParty: ${entries.find(e => e.id === completingEntryId)?.partyName || 'Unknown'}\nInspected: ${inspectionProgress[completingEntryId]?.inspectedBags || 0} bags\n\nThe lot will be finalized at the current inspected bags count and proceed to the inventory stage.`}
          type="confirm"
          showInput={false}
          confirmText="Complete Lot"
          cancelText="Cancel"
          onConfirm={() => {
            handleCompleteLot(completingEntryId);
            setIsCompleteModalOpen(false);
            setCompletingEntryId(null);
          }}
          onCancel={() => {
            setIsCompleteModalOpen(false);
            setCompletingEntryId(null);
          }}
        />
      )}
      {resumingEntryId && (
        <ConfirmationModal
          isOpen={isResumeModalOpen}
          title="Confirm Resume Lot"
          message={`Are you sure you want to resume this closed lot? This will reopen it for supervisor entries.`}
          type="confirm"
          showInput={false}
          confirmText="Resume Lot"
          cancelText="Cancel"
          onConfirm={executeResumeLot}
          onCancel={() => {
            setIsResumeModalOpen(false);
            setResumingEntryId(null);
          }}
        />
      )}
      {detailModalEntry && (
        <SampleEntryDetailModal
          detailEntry={detailModalEntry as any}
          detailMode="history"
          progressiveMode={true}
          onClose={() => {
            setDetailModalEntry(null);
            setTargetLorryTripId(null);
            loadEntries(true);
          }}
          showCollectorLoginPair={false}
          onUpdate={() => loadEntries(true)}
          onTriggerDispute={(entry) => {
            setDetailModalEntry(null);
            handleOpenEditValues(entry, 'dispute');
          }}
          targetLorryTripId={targetLorryTripId || undefined}
          targetRateLinkAction={async (rateInfo) => {
            if (!targetLorryTripId) return;
            try {
              const token = localStorage.getItem('token');
              // Settle/Link price configuration parameters back to final-price or update-trip endpoint
              const payload = {
                isFinalized: true,
                finalBaseRate: rateInfo.rate,
                finalBaseRateType: rateInfo.rateType,
                finalSute: rateInfo.sute,
                finalSuteUnit: rateInfo.suteUnit,
                moistureValue: rateInfo.moisture,
                revisedHamali: rateInfo.hamali || null,
                hamaliUnit: rateInfo.hamaliUnit,
                revisedLf: rateInfo.lf || null,
                lfUnit: rateInfo.lfUnit,
                revisedRateOption: rateInfo.isDispute ? 'dispute' : (rateInfo.isRevision ? 'revision' : 'final'),
                isDispute: rateInfo.isDispute,
                isRevision: rateInfo.isRevision,
                linkedRevisionId: rateInfo.linkedRevisionId || null,
                disputeReason: rateInfo.disputeReason || '',
                targetLorryTripId: targetLorryTripId,
                bankLoan: (rateInfo as any).bankLoan,
                bankLoanValue: (rateInfo as any).bankLoanValue,
                bankLoanUnit: (rateInfo as any).bankLoanUnit,
                marketPrice: rateInfo.marketPrice,
                marketPriceValue: rateInfo.marketPriceValue,
                marketPriceUnit: rateInfo.marketPriceUnit,
                checkPost: rateInfo.checkPost,
                checkPostValue: rateInfo.checkPostValue
              };
              
              const res = await axios.post(
                `${API_URL}/sample-entries/${detailModalEntry.id}/final-price`,
                payload,
                { headers: { Authorization: `Bearer ${token}` } }
              );
              
              if (res.data?.pendingApproval) {
                showNotification('⏳ Rate edit submitted for Admin approval!', 'warning');
              } else {
                showNotification('Patti Rate manually linked to lorry trip successfully!', 'success');
              }
              // Keep modal open, only load entries to update background calculations and trigger list refreshing
              await loadEntries(true);
              if (detailModalEntry) {
                await openDetailEntry(detailModalEntry);
              }
            } catch (err: any) {
              console.error(err);
              showNotification(err.response?.data?.error || 'Failed to manually link patti rate details', 'error');
            }
          }}
        />
      )}

      {selectedLorryForComparison && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 20000,
            padding: '16px'
          }}
          onClick={() => setSelectedLorryForComparison(null)}
        >
          <div
            style={{
              background: '#ffffff',
              width: '100%',
              maxWidth: '1200px',
              borderRadius: '10px',
              boxShadow: '0 16px 50px rgba(0,0,0,0.25)',
              overflow: 'hidden',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ background: '#1565c0', color: '#fff', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '18px', fontWeight: '800' }}>
                  {selectedLorryForComparison.singleLorryMode ? 'Lorry Sampling Stage Comparison' : 'Lorry Progressive Inspection Trips & Comparison'}
                </div>
                <div style={{ fontSize: '12px', opacity: 0.95, marginTop: '4px' }}>
                  {selectedLorryForComparison.singleLorryMode ? (
                    `Lorry Number: ${selectedLorryForComparison.lorryNumber?.toUpperCase()}`
                  ) : (
                    `Party Name: ${selectedLorryForComparison.partyName || 'Direct'} | Variety: ${selectedLorryForComparison.variety} | Allotted: ${selectedLorryForComparison.totalBags} Bags | Inspected: ${selectedLorryForComparison.inspectedBags} Bags`
                  )}
                </div>
              </div>
              <button
                onClick={() => setSelectedLorryForComparison(null)}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '50%',
                  width: '30px',
                  height: '30px',
                  color: 'white',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                  fontSize: '14px'
                }}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '12px 16px', overflowY: 'auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {selectedLorryForComparison.previousInspections && selectedLorryForComparison.previousInspections.map((inspection: any, idx: number) => {
                const stages = inspection.samplingStages || {};

                const formatField = (val: any) => {
                  if (val === null || val === undefined || val === '') return '-';
                  return String(val);
                };

                const formatMoisture = (stageObj: any) => {
                  const raw = stageObj.moistureRaw;
                  const val = stageObj.moisture;
                  if (raw) return `${raw}%`;
                  if (val !== undefined && val !== null) return `${val}%`;
                  return '-';
                };
                const formatCutting = (stageObj: any) => {
                  if (stageObj.cutting1 === undefined || stageObj.cutting1 === null) return '-';
                  return `${stageObj.cutting1}x${stageObj.cutting2 || 0}`;
                };

                const formatBend = (stageObj: any) => {
                  if (stageObj.bend1 === undefined || stageObj.bend1 === null) return '-';
                  return `${stageObj.bend1}x${stageObj.bend2 || 0}`;
                };

                const getNitAvgLabel = (nitValue: string) => {
                  if (!nitValue) return 'Nit Avg';
                  const clean = nitValue.trim().replace(/^(nit_avg|nit\s*)/i, '').trim();
                  return `Nit Avg (${clean})`;
                };

                const renderRow = (name: string, color: string, bgColor: string, stageObj: any, isFull: boolean) => {
                  const rowHasSmell = stageObj.smellHas === true || String(stageObj.smellHas).trim().toUpperCase() === 'YES';
    const smellTypeNormalized = String(stageObj.smellType || '').trim().toUpperCase();
    const isDarkSmell = rowHasSmell && smellTypeNormalized === 'DARK';
    const isMediumSmell = rowHasSmell && smellTypeNormalized === 'MEDIUM';
    const isLightSmell = rowHasSmell && smellTypeNormalized === 'LIGHT';

    const finalRowBg = isDarkSmell ? '#b91c1c' : (isMediumSmell ? '#fca5a5' : (isLightSmell ? '#fee2e2' : (rowHasSmell ? '#ffebee' : bgColor)));
    const finalTextColor = isDarkSmell ? '#ffffff' : '#1a1a1a';
    const finalKadigaColor = isDarkSmell ? '#ffffff' : '#7c2d12';
                  const isKadiga = stageObj.kadiga === 'Y' || stageObj.kadiga === 'Yes' || stageObj.kadiga === true || stageObj.kadiga === 'true';
                  const hasPaddyWb = !!stageObj.paddyWbEnabled;
                  return (
                    <tr key={name} style={{ borderBottom: '1px solid #cbd5e1', backgroundColor: finalRowBg }}>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', fontWeight: '800', color: isDarkSmell ? '#ffffff' : color }}>{name}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500' }}>{formatField(stageObj.reportedBy)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500' }}>
                        {stageObj.reportedAt ? new Date(stageObj.reportedAt).toLocaleDateString('en-GB') + ', ' + new Date(stageObj.reportedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase() : '-'}
                      </td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '600' }}>{formatMoisture(stageObj)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '600', width: '55px' }}>{formatCutting(stageObj)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '600', width: '55px' }}>{formatBend(stageObj)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '55px' }}>{(() => { const v = stageObj.grainsCountRaw || stageObj.grainsCount; return (v !== null && v !== undefined && v !== '') ? `(${v})` : '-'; })()}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '45px' }}>{formatField(stageObj.mixRaw || stageObj.mix)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '45px' }}>{stageObj.smixEnabled ? formatField(stageObj.mixSRaw || stageObj.mixS) || 'Yes' : '-'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '45px' }}>{stageObj.lmixEnabled ? formatField(stageObj.mixLRaw || stageObj.mixL) || 'Yes' : '-'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '45px' }}>{formatField(stageObj.kanduRaw || stageObj.kandu)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '45px' }}>{formatField(stageObj.oilRaw || stageObj.oil)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '45px' }}>{formatField(stageObj.skRaw || stageObj.sk)}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '50px' }}>{stageObj.smellHas === true || String(stageObj.smellHas).trim().toUpperCase() === 'YES' ? (stageObj.smellType || 'Yes') : '-'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '500', width: '50px' }}>{hasPaddyWb ? formatField(stageObj.paddyWbRaw || stageObj.paddyWb) : '-'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalKadigaColor, fontWeight: '700', width: '80px' }}>
                        {(() => {
                          const hasColor = !!stageObj.paddyColorEnabled && !!stageObj.paddyColor;
                          const hasKadiga = isKadiga;
                          if (!hasColor && !hasKadiga) return '-';
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                              {hasColor && <span>{formatField(stageObj.paddyColor)}</span>}
                              {hasColor && hasKadiga && <hr style={{ width: '100%', border: 'none', borderTop: '1px dashed #cbd5e1', margin: '2px 0' }} />}
                              {hasKadiga && <span>ಕಡಿಗಾ: Yes</span>}
                            </div>
                          );
                        })()}
                      </td>
                      
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center', color: finalTextColor, fontWeight: '700' }}>{isFull ? formatField(stageObj.actualBags || inspection.bags) : '-'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>
                        {stageObj.imageUrl ? <a href={resolveMediaUrl(stageObj.imageUrl)} target="_blank" rel="noreferrer" style={{ color: '#1565c0', fontWeight: 'bold' }}>🖼️ View</a> : '-'}
                      </td>
                    </tr>
                  );
                };

                const isLorryNotAdded = !inspection.lorryNumber || 
                  ['LOT_AVG', 'BALANCED_LOT'].includes(inspection.lorryNumber.toUpperCase().trim()) ||
                  inspection.lorryNumber.toLowerCase().includes('next loading lorry');

                const actualLoadNumber = selectedLorryForComparison.singleLorryMode && selectedLorryForComparison.loadNumber
                  ? selectedLorryForComparison.loadNumber
                  : idx + 1;
                const tripHeaderLabel = isLorryNotAdded
                  ? <span style={{ color: 'white', fontWeight: '900' }}>Next Loading Lorry Sampling: Lot Avg Sampling or Balance Lot Sampling</span>
                  : actualLoadNumber === 1
                    ? `Load 1 - Loading Sample Details : ${inspection.lorryNumber?.toUpperCase() || ''}`
                    : `Load ${actualLoadNumber} - Lorry Number: ${inspection.lorryNumber?.toUpperCase() || ''}`;

                return (
                  <div key={inspection.id} style={{ border: '1px solid #f2cfb6', borderRadius: '8px', overflow: 'hidden' }}>
                    <div style={{ background: 'linear-gradient(90deg, #f2711c 0%, #f26202 100%)', padding: '8px 12px', fontWeight: 'bold', fontSize: '12px', color: '#fff', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{tripHeaderLabel} | Bags Loaded: {stages.full_avg?.actualBags || inspection.bags || '-'}</span>
                      <span>Reported By: {inspection.reportedBy?.username || 'System'} | Date: {new Date(inspection.inspectionDate).toLocaleDateString()}</span>
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', border: '1px solid #f2cfb6' }}>
                        <thead>
                          <tr style={{ background: '#f1f5f9', color: '#334155', borderBottom: '2px solid #cbd5e1' }}>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'left', border: '1px solid #cbd5e1' }}>SAMPLE / STAGE</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1' }}>REPORTED BY</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1' }}>REPORTED AT</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1' }}>MOISTURE</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '55px' }}>CUTTING</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '55px' }}>BEND</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '55px' }}>GRAINS</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '45px' }}>MIX</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '45px' }}>S MIX</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '45px' }}>L MIX</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '45px' }}>KANDU</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '45px' }}>OIL</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '45px' }}>SK</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '50px' }}>SMELL</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '50px' }}>PADDY WB</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1', width: '80px' }}>P COLOR</th>
                            
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1' }}>LOADED BAGS</th>
                            <th style={{ padding: '5px 8px', fontWeight: '800', textAlign: 'center', border: '1px solid #cbd5e1' }}>PHOTO</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const stageKeys = Object.keys(stages)
                              .filter(key => stages[key] && stages[key].reportedBy)
                              .sort((a, b) => {
                                const timeA = new Date(stages[a].reportedAt || stages[a].createdAt || stages[a].updatedAt || 0).getTime();
                                const timeB = new Date(stages[b].reportedAt || stages[b].createdAt || stages[b].updatedAt || 0).getTime();
                                return timeA - timeB;
                              });
                            return stageKeys.map((key) => {
                              const stageObj = stages[key];
                              let name = '';
                              let color = '#333';
                              let bgColor = '#fff';
                              let isFull = false;

                              if (key === 'lot_avg') {
                                name = 'Lot Avg';
                                color = '#000000';
                                bgColor = '#ffffff';
                              } else if (key.startsWith('lot_avg_hold')) {
                                name = 'Lot Avg (Hold)';
                                color = '#d97706';
                                bgColor = '#fffbeb';
                              } else if (key.startsWith('nit_avg')) {
                                name = getNitAvgLabel(stageObj.nit || '');
                                color = '#000000';
                                bgColor = '#ffffff';
                              } else if (key === 'half_lorry') {
                                name = 'Half Lorry';
                                color = '#000000';
                                bgColor = '#ffffff';
                              } else if (key.startsWith('half_lorry_hold')) {
                                name = 'Half Lorry (Hold)';
                                color = '#d97706';
                                bgColor = '#fffbeb';
                              } else if (key === 'full_avg') {
                                name = 'Full Avg Lorry';
                                color = '#000000';
                                bgColor = '#ffffff';
                                isFull = true;
                              } else if (key.startsWith('full_avg_hold')) {
                                name = 'Full Avg Lorry (Hold)';
                                color = '#d97706';
                                bgColor = '#fffbeb';
                                isFull = true;
                              } else if (key === 'balanced_lot') {
                                name = 'Balanced Lot';
                                color = '#000000';
                                bgColor = '#ffffff';
                              } else if (key.startsWith('balanced_lot_hold')) {
                                name = 'Balanced Lot (Hold)';
                                color = '#d97706';
                                bgColor = '#fffbeb';
                              } else {
                                name = key;
                              }

                              return renderRow(name, color, bgColor, stageObj, isFull);
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
              <button
                onClick={() => setSelectedLorryForComparison(null)}
                style={{ marginTop: '8px', width: '100%', padding: '9px', background: '#1565c0', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', fontWeight: '700', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Paddy Lorry Freight (LF) Payment Modal */}
      {lorryFreightModal.isOpen && lorryFreightModal.entry && lorryFreightModal.inspection && (() => {
        const { entry, inspection, freightRate, freightUnit, wbAmount, showWb, shortageAmount, showShortage, lfAdvanceBrk, showLfAdvance, customAdditions, customDeductions, remarks, loadedDate, createdDate, isSaving } = lorryFreightModal;
        const bags = Number(getApprovedFullAvgBags(inspection.samplingStages || {}, inspection.bags) || 0);
        const resolvedRawNetWeight = inspection.lorryTransitDetail?.netWeight ?? inspection.netWeight ?? inspection.lorryTransitDetail?.partyNetWeight ?? inspection.partyNetWeight ?? (entry.lotAllotment?.physicalInspections?.find((i: any) => i.id === inspection.id)?.lorryTransitDetail?.netWeight) ?? 0;
        const netWeight = Number(resolvedRawNetWeight) || 0;
        const rateNum = Number(freightRate) || 0;
        const hasMissingWeightForQtl = freightUnit === 'per_qtl' && (!netWeight || netWeight <= 0);

        const baseFreight = freightUnit === 'per_qtl'
          ? (netWeight > 0 ? Number(((netWeight / 100) * rateNum).toFixed(2)) : 0)
          : Number((bags * rateNum).toFixed(2));

        const totalCustomAdd = customAdditions.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
        const totalCustomDed = customDeductions.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
        const totalPayable = Number((baseFreight + (showWb ? Number(wbAmount) || 0 : 0) - (showShortage ? Number(shortageAmount) || 0 : 0) - (showLfAdvance ? Number(lfAdvanceBrk) || 0 : 0) + totalCustomAdd - totalCustomDed).toFixed(2));

        const handleAddAdditionRow = () => {
          setLorryFreightModal(prev => ({
            ...prev,
            customAdditions: [...prev.customAdditions, { id: `lf-add-${Date.now()}`, label: '', amount: '' }]
          }));
        };

        const handleRemoveAdditionRow = (id: string) => {
          setLorryFreightModal(prev => ({
            ...prev,
            customAdditions: prev.customAdditions.filter(item => item.id !== id)
          }));
        };

        const handleUpdateAdditionRow = (id: string, field: 'label' | 'amount', value: string) => {
          setLorryFreightModal(prev => ({
            ...prev,
            customAdditions: prev.customAdditions.map(item => item.id === id ? { ...item, [field]: value } : item)
          }));
        };

        const handleAddDeductionRow = () => {
          setLorryFreightModal(prev => ({
            ...prev,
            customDeductions: [...prev.customDeductions, { id: `lf-less-${Date.now()}`, label: '', amount: '' }]
          }));
        };

        const handleRemoveDeductionRow = (id: string) => {
          setLorryFreightModal(prev => ({
            ...prev,
            customDeductions: prev.customDeductions.filter(item => item.id !== id)
          }));
        };

        const handleUpdateDeductionRow = (id: string, field: 'label' | 'amount', value: string) => {
          setLorryFreightModal(prev => ({
            ...prev,
            customDeductions: prev.customDeductions.map(item => item.id === id ? { ...item, [field]: value } : item)
          }));
        };

        return (
          <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 12000, padding: '16px'
          }}>
            <div style={{
              background: '#ffffff', borderRadius: '12px', maxWidth: '620px', width: '100%',
              maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
              border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column'
            }}>
              {/* Header */}
              <div style={{
                padding: '16px 20px', borderBottom: '1px solid #e2e8f0',
                background: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
                color: '#ffffff', borderRadius: '12px 12px 0 0'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ fontSize: '11px', background: 'rgba(255,255,255,0.2)', padding: '3px 8px', borderRadius: '4px' }}>
                    📅 Loaded: <strong>{loadedDate || '-'}</strong>
                  </div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, letterSpacing: '0.3px', textAlign: 'center' }}>
                    🚛 Paddy Lorry Freight
                  </h3>
                  <div style={{ fontSize: '11px', background: 'rgba(255,255,255,0.2)', padding: '3px 8px', borderRadius: '4px' }}>
                    ⏱ Created: <strong>{createdDate || '-'}</strong>
                  </div>
                </div>

                {/* Sub-header info */}
                <div style={{
                  background: 'rgba(255,255,255,0.12)', borderRadius: '6px', padding: '8px 12px',
                  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '6px', fontSize: '12px'
                }}>
                  <div><span style={{ opacity: 0.8 }}>Broker:</span> <strong>{entry.brokerName || '-'}</strong></div>
                  <div><span style={{ opacity: 0.8 }}>Party:</span> <strong>{entry.partyName || '-'}</strong></div>
                  <div><span style={{ opacity: 0.8 }}>Lorry No:</span> <strong>{inspection.lorryNumber || '-'}</strong></div>
                  <div><span style={{ opacity: 0.8 }}>Bags:</span> <strong>{bags}</strong></div>
                  <div><span style={{ opacity: 0.8 }}>Variety:</span> <strong>{entry.variety || '-'}</strong></div>
                  <div>
                    <span style={{ opacity: 0.8 }}>Net Wt:</span>{' '}
                    <strong>{netWeight > 0 ? `${netWeight.toLocaleString('en-IN')} Kg` : 'Not recorded'}</strong>
                  </div>
                </div>
              </div>

              {/* Body Content */}
              <div style={{ padding: '20px', flex: 1 }}>
                {/* Rate type & Rate display section (Freezed from Final Rate) */}
                <div style={{
                  background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px', marginBottom: '14px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>
                        LF Rate:
                      </span>
                      <span style={{
                        background: '#e0e7ff', color: '#3730a3', padding: '3px 8px', borderRadius: '4px',
                        fontSize: '13px', fontWeight: 800
                      }}>
                        ₹{Number(freightRate || 0).toFixed(2)} {freightUnit === 'per_qtl' ? '/ qtl' : '/ bag'}
                      </span>
                    </div>

                    <div style={{ textAlign: 'right', fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>
                      {freightUnit === 'per_qtl' ? (
                        netWeight > 0 ? (
                          <span>({netWeight.toLocaleString('en-IN')} Kg ÷ 100) × ₹{rateNum} = <strong style={{ color: '#16a34a' }}>₹{baseFreight.toLocaleString('en-IN')}</strong></span>
                        ) : (
                          <span style={{ color: '#dc2626', fontSize: '11px' }}>Net weight missing</span>
                        )
                      ) : (
                        <span>{bags} Bags × ₹{rateNum} = <strong style={{ color: '#16a34a' }}>₹{baseFreight.toLocaleString('en-IN')}</strong></span>
                      )}
                    </div>
                  </div>

                  {hasMissingWeightForQtl && (
                    <div style={{
                      marginTop: '8px', padding: '6px 10px', background: '#fef2f2', border: '1px solid #fecaca',
                      borderRadius: '5px', color: '#b91c1c', fontSize: '11px', fontWeight: 600
                    }}>
                      ⚠️ Lorry Net Weight has not been recorded yet. Please record weighbridge weight before submitting freight Per Quintal.
                    </div>
                  )}
                </div>

                {/* Additions / Deductions Items List */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px', marginBottom: '14px' }}>
                  {/* Base Freight Display Row */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                      Base Freight:
                    </span>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#16a34a' }}>
                      ₹{baseFreight.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {/* Add: WB (Weighbridge) */}
                  {showWb && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ width: '150px', fontSize: '13px', fontWeight: 600, color: '#16a34a' }}>Add: WB:</span>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>₹</span>
                        <input
                          type="number"
                          step="0.01"
                          value={wbAmount === '0' ? '' : wbAmount}
                          onChange={(e) => setLorryFreightModal(prev => ({ ...prev, wbAmount: e.target.value === '' ? '0' : e.target.value }))}
                          placeholder="0"
                          style={{ width: '90px', padding: '4px 6px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px', textAlign: 'right', fontWeight: 700 }}
                        />
                      </div>
                      <span style={{ width: '90px', textAlign: 'right', fontSize: '13px', fontWeight: 700, color: '#16a34a' }}>
                        + ₹{Number(wbAmount || 0).toLocaleString('en-IN')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLorryFreightModal(prev => ({ ...prev, showWb: false, wbAmount: '0' }))}
                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                        title="Remove WB"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Less: Shortage */}
                  {showShortage && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ width: '150px', fontSize: '13px', fontWeight: 600, color: '#dc2626' }}>Shortage:</span>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>₹</span>
                        <input
                          type="number"
                          step="0.01"
                          value={shortageAmount === '0' ? '' : shortageAmount}
                          onChange={(e) => setLorryFreightModal(prev => ({ ...prev, shortageAmount: e.target.value === '' ? '0' : e.target.value }))}
                          placeholder="0"
                          style={{ width: '90px', padding: '4px 6px', fontSize: '12px', border: '1.5px solid #dc2626', borderRadius: '4px', textAlign: 'right', fontWeight: 700 }}
                        />
                      </div>
                      <span style={{ width: '90px', textAlign: 'right', fontSize: '13px', fontWeight: 700, color: '#dc2626' }}>
                        - ₹{Number(shortageAmount || 0).toLocaleString('en-IN')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLorryFreightModal(prev => ({ ...prev, showShortage: false, shortageAmount: '0' }))}
                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                        title="Remove Shortage"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Less: LF Advance (BRK) */}
                  {showLfAdvance && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <div style={{ width: '150px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#dc2626', display: 'block' }}>LF Advance (brk):</span>
                      </div>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>₹</span>
                        <input
                          type="number"
                          step="0.01"
                          value={lfAdvanceBrk === '0' ? '' : lfAdvanceBrk}
                          onChange={(e) => setLorryFreightModal(prev => ({ ...prev, lfAdvanceBrk: e.target.value === '' ? '0' : e.target.value }))}
                          placeholder="0"
                          style={{ width: '90px', padding: '4px 6px', fontSize: '12px', border: '1.5px solid #dc2626', borderRadius: '4px', textAlign: 'right', fontWeight: 700 }}
                        />
                      </div>
                      <span style={{ width: '90px', textAlign: 'right', fontSize: '13px', fontWeight: 700, color: '#dc2626' }}>
                        - ₹{Number(lfAdvanceBrk || 0).toLocaleString('en-IN')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLorryFreightModal(prev => ({ ...prev, showLfAdvance: false, lfAdvanceBrk: '0' }))}
                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                        title="Remove LF Advance"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Dynamic Custom Addition Rows */}
                  {customAdditions.map(item => (
                    <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ width: '40px', fontSize: '12px', fontWeight: 700, color: '#16a34a' }}>Add:</span>
                      <input
                        type="text"
                        placeholder="Addition Description (Alphanumeric)"
                        value={item.label}
                        onChange={(e) => handleUpdateAdditionRow(item.id, 'label', e.target.value)}
                        style={{ flex: 1, padding: '4px 8px', fontSize: '12px', border: '1px solid #16a34a', borderRadius: '4px' }}
                      />
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>₹</span>
                        <input
                          type="number"
                          placeholder="Amount"
                          value={item.amount}
                          onChange={(e) => handleUpdateAdditionRow(item.id, 'amount', e.target.value)}
                          style={{ width: '85px', padding: '4px 6px', fontSize: '12px', border: '1px solid #16a34a', borderRadius: '4px', textAlign: 'right', fontWeight: 700 }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAdditionRow(item.id)}
                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                        title="Remove row"
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  {/* Dynamic Custom Deduction Rows */}
                  {customDeductions.map(item => (
                    <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ width: '40px', fontSize: '12px', fontWeight: 700, color: '#dc2626' }}>Less:</span>
                      <input
                        type="text"
                        placeholder="Deduction Description (Alphanumeric)"
                        value={item.label}
                        onChange={(e) => handleUpdateDeductionRow(item.id, 'label', e.target.value)}
                        style={{ flex: 1, padding: '4px 8px', fontSize: '12px', border: '1px solid #dc2626', borderRadius: '4px' }}
                      />
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>₹</span>
                        <input
                          type="number"
                          placeholder="Amount"
                          value={item.amount}
                          onChange={(e) => handleUpdateDeductionRow(item.id, 'amount', e.target.value)}
                          style={{ width: '85px', padding: '4px 6px', fontSize: '12px', border: '1px solid #dc2626', borderRadius: '4px', textAlign: 'right', fontWeight: 700 }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDeductionRow(item.id)}
                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                        title="Remove row"
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  {/* Add Row & Restore Buttons */}
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', paddingTop: '8px' }}>
                    {!showWb && (
                      <button
                        type="button"
                        onClick={() => setLorryFreightModal(prev => ({ ...prev, showWb: true }))}
                        style={{ background: 'none', border: 'none', color: '#16a34a', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                      >
                        + Add WB
                      </button>
                    )}
                    {!showShortage && (
                      <button
                        type="button"
                        onClick={() => setLorryFreightModal(prev => ({ ...prev, showShortage: true }))}
                        style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                      >
                        + Add Shortage
                      </button>
                    )}
                    {!showLfAdvance && (
                      <button
                        type="button"
                        onClick={() => setLorryFreightModal(prev => ({ ...prev, showLfAdvance: true }))}
                        style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                      >
                        + Add LF Advance (brk)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleAddAdditionRow}
                      style={{ background: 'none', border: 'none', color: '#16a34a', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                    >
                      + Add Addition Row
                    </button>
                    <button
                      type="button"
                      onClick={handleAddDeductionRow}
                      style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: 700, fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                    >
                      + Add Less Row
                    </button>
                  </div>
                </div>

                {/* Remarks */}
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '3px', display: 'block' }}>
                    Remarks (Optional):
                  </label>
                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={(e) => setLorryFreightModal(prev => ({ ...prev, remarks: e.target.value }))}
                    placeholder="Enter any freight notes / payment remarks..."
                    style={{ width: '100%', padding: '6px 8px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px', boxSizing: 'border-box', resize: 'vertical' }}
                  />
                </div>

                {/* Grand Total Summary Box */}
                <div style={{
                  background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)',
                  border: '2px solid #86efac', borderRadius: '8px', padding: '12px 16px',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                }}>
                  <div>
                    <span style={{ fontSize: '12px', color: '#15803d', fontWeight: 700, display: 'block' }}>
                      TOTAL NET PAYABLE FREIGHT
                    </span>
                    <span style={{ fontSize: '10px', color: '#166534' }}>
                      (Base Freight + WB - Shortage - LF Advance + Additions - Deductions)
                    </span>
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: '#15803d' }}>
                    ₹{totalPayable.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Modal Actions Footer */}
              <div style={{
                padding: '14px 20px', borderTop: '1px solid #e2e8f0', background: '#f8fafc',
                display: 'flex', justifyContent: 'flex-end', gap: '10px', borderRadius: '0 0 12px 12px'
              }}>
                <button
                  type="button"
                  onClick={() => setLorryFreightModal(prev => ({ ...prev, isOpen: false }))}
                  disabled={isSaving}
                  style={{ padding: '8px 16px', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#ffffff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', color: '#475569' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveLorryFreight}
                  disabled={isSaving || hasMissingWeightForQtl}
                  style={{
                    padding: '8px 20px', border: 'none', borderRadius: '6px',
                    background: hasMissingWeightForQtl ? '#94a3b8' : 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
                    color: '#ffffff', fontSize: '13px', fontWeight: 700,
                    cursor: (isSaving || hasMissingWeightForQtl) ? 'not-allowed' : 'pointer',
                    boxShadow: hasMissingWeightForQtl ? 'none' : '0 2px 6px rgba(22, 163, 74, 0.3)'
                  }}
                >
                  {isSaving ? 'Saving...' : 'Save LF Payment'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
export default AllottedSupervisors;


