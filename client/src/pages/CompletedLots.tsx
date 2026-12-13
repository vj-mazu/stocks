import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { API_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { toast } from '../utils/toast';
import { SampleEntryDetailModal } from '../components/SampleEntryDetailModal';

interface SampleEntry {
    id: string;
    entryDate: string;
    brokerName: string;
    variety: string;
    partyName: string;
    location: string;
    bags: number;
    packaging: string;
    workflowStatus: string;
    qualityParameters?: any;
    offering?: any;
    creator?: { username: string };
    entryType?: string;
    lorryNumber?: string;
    lotAllotment?: {
        id: number;
        allottedBags: number;
        allottedToSupervisorId: number;
        closedAt: string | null;
        supervisor?: {
            id: number;
            username: string;
            fullName: string | null;
        };
        physicalInspections?: any[];
    };
    createdAt?: string;
}

interface InspectionProgress {
    totalBags: number;
    inspectedBags: number;
    remainingBags: number;
    progressPercentage: number;
    previousInspections: any[];
}

const toTitleCase = (str: string) => {
    if (!str) return '';
    return str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase());
};

const toNumberText = (value: any, digits = 2) => {
    const num = Number(value);
    return Number.isFinite(num) ? num.toFixed(digits).replace(/\.00$/, '') : '-';
};

const formatIndianCurrency = (value: any) => {
    const num = Number(value);
    return Number.isFinite(num)
        ? num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '-';
};

const formatPackagingLabel = (value?: string | number | null) => {
    const raw = String(value ?? '').trim();
    if (!raw) return '-';
    const normalized = raw.toLowerCase();
    if (normalized === '0' || normalized === 'loose') return 'Loose';
    if (normalized === '75' || normalized === '75 kg') return '75 Kg';
    if (normalized === '40' || normalized === '40 kg') return '40 Kg';
    if (normalized === '26' || normalized === '26 kg') return '26 Kg';
    if (normalized === '50' || normalized === '50 kg') return '50 Kg';
    return `${raw} Kg`;
};

const getDisplayedEntryTypeCode = (entry: any) => {
    const type = entry.entryType || entry.originalEntryType || 'MS';
    if (type === 'MILL_SAMPLE') return 'MS';
    if (type === 'LOCATION_SAMPLE') return 'LS';
    if (type === 'DIRECT_LOADED_VEHICLE') return 'DV';
    if (type === 'READY_LORRY') return 'RL';
    return 'MS';
};

const getProgressColor = (percentage: number) => {
    if (percentage >= 100) return '#4caf50'; // Green
    if (percentage >= 50) return '#ff9800';  // Orange
    return '#f44336';                         // Red
};

const getEntryTypeTextColor = (code: string) => {
    if (code === 'MS') return '#166534';
    if (code === 'LS') return '#c2410c';
    if (code === 'RL') return '#1565c0';
    if (code === 'DV') return '#b7791f';
    return '#1e293b';
};

const getOriginalEntryTypeCode = (entry: any) => {
    const type = entry.originalEntryType || entry.entryType || 'MS';
    if (type === 'MILL_SAMPLE') return 'MS';
    if (type === 'LOCATION_SAMPLE') return 'LS';
    if (type === 'DIRECT_LOADED_VEHICLE') return 'DV';
    if (type === 'READY_LORRY') return 'RL';
    return 'MS';
};

const getConvertedEntryTypeCode = (entry: any) => {
    const type = entry.entryType || 'MS';
    if (type === 'MILL_SAMPLE') return 'MS';
    if (type === 'LOCATION_SAMPLE') return 'LS';
    if (type === 'DIRECT_LOADED_VEHICLE') return 'DV';
    if (type === 'READY_LORRY') return 'RL';
    return 'MS';
};

const isConvertedResampleType = (entry: any) => {
    return !!entry.originalEntryType && entry.originalEntryType !== entry.entryType;
};

const formatShortDate = (dateString?: string | null) => {
    if (!dateString) return '-';
    try {
        const d = new Date(dateString);
        if (isNaN(d.getTime())) return '-';
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
        return '-';
    }
};

interface CompletedLotsProps {
    excludeEntryType?: string;
}



const CompletedLots: React.FC<CompletedLotsProps> = ({ excludeEntryType }) => {
    const { user } = useAuth();
    const [entries, setEntries] = useState<SampleEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [activeCursor, setActiveCursor] = useState<string | null>(null);
    const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
    const [hasNextPage, setHasNextPage] = useState(false);
    const [nextPageCursor, setNextPageCursor] = useState<string | null>(null);
    const [showFilters, setShowFilters] = useState(false);
    const [filters, setFilters] = useState({ broker: '', variety: '', party: '', location: '', startDate: '', endDate: '' });
    const [expandedEntries, setExpandedEntries] = useState<{ [key: string]: boolean }>({});
    const [inspectionProgress, setInspectionProgress] = useState<{ [key: string]: InspectionProgress }>({});
    const pageSize = 50;

    // Sub-tab state
    const [currentPattiTab, setCurrentPattiTab] = useState<'pending' | 'completed'>('pending');

    // States for patti calculation modal
    const [selectedEntryForPatti, setSelectedEntryForPatti] = useState<any | null>(null);
    const [selectedPattiInitialMode, setSelectedPattiInitialMode] = useState<'mill' | 'party'>('mill');
    const [pattiDropdownOpenId, setPattiDropdownOpenId] = useState<string | null>(null);
    const [isPattiReadOnly, setIsPattiReadOnly] = useState<boolean>(false);

    // State for opening the detail patti modal
    const [selectedEntryForDetail, setSelectedEntryForDetail] = useState<any | null>(null);
    const [targetLorryTripId, setTargetLorryTripId] = useState<string | null>(null);

    const fetchEntries = useCallback(async () => {
        setLoading(true);
        try {
            const token = localStorage.getItem('token');
            const params: Record<string, string> = { 
                pageSize: String(pageSize),
                pattiStatus: currentPattiTab
            };
            if (activeCursor) {
                params.cursor = activeCursor;
            }
            if (filters.broker) params.broker = filters.broker;
            if (filters.variety) params.variety = filters.variety;
            if (filters.party) params.party = filters.party;
            if (filters.location) params.location = filters.location;
            if (filters.startDate) params.startDate = filters.startDate;
            if (filters.endDate) params.endDate = filters.endDate;
            if (excludeEntryType) params.excludeEntryType = excludeEntryType;

            const res = await axios.get(`${API_URL}/sample-entries/tabs/completed-lots`, {
                params,
                headers: { Authorization: `Bearer ${token}` }
            });
            
            const data = res.data as any;
            const fetchedEntries = data.entries || [];
            setEntries(fetchedEntries);
            setHasNextPage(data.pagination?.hasNextPage || false);
            setNextPageCursor(data.pagination?.nextCursor || null);

            // Compute inspection progress details locally
            const progressCache: { [key: string]: InspectionProgress } = {};
            fetchedEntries.forEach((entry: any) => {
                const totalBags = entry.lotAllotment?.allottedBags || entry.bags || 0;
                const inspections = entry.lotAllotment?.physicalInspections || [];
                const inspectedBags = inspections.reduce((sum: number, inspection: any) => sum + (inspection.bags || 0), 0);
                const remainingBags = entry.lotAllotment?.closedAt ? 0 : Math.max(0, totalBags - inspectedBags);
                const progressPercentage = entry.lotAllotment?.closedAt ? 100 : Math.min(100, (totalBags > 0 ? (inspectedBags / totalBags) * 100 : 0));
                
                progressCache[entry.id] = {
                    totalBags,
                    inspectedBags,
                    remainingBags,
                    progressPercentage,
                    previousInspections: [...inspections].sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                };
            });
            setInspectionProgress(progressCache);

        } catch (err) {
            console.error('Error fetching completed lots:', err);
        }
        setLoading(false);
    }, [activeCursor, filters, excludeEntryType, currentPattiTab]);

    useEffect(() => {
        fetchEntries();
    }, [fetchEntries]);

    // Reset pagination when tab changes
    useEffect(() => {
        setActiveCursor(null);
        setCursorStack([null]);
    }, [currentPattiTab]);

    const toggleExpand = (entryId: string) => {
        setExpandedEntries(prev => ({
            ...prev,
            [entryId]: !prev[entryId]
        }));
    };

    const handleNextPage = () => {
        if (nextPageCursor) {
            setCursorStack(prev => [...prev, nextPageCursor]);
            setActiveCursor(nextPageCursor);
        }
    };

    const handlePrevPage = () => {
        if (cursorStack.length > 1) {
            const newStack = [...cursorStack];
            newStack.pop();
            const prevCursor = newStack[newStack.length - 1];
            setCursorStack(newStack);
            setActiveCursor(prevCursor);
        }
    };

    const handleActionClick = () => {
        toast.info("Still not updated");
    };

    const handleOpenDetailModal = (entry: SampleEntry) => {
        setSelectedEntryForDetail(entry);
        setTargetLorryTripId(null);
    };

    return (
        <div>
            {/* Sub-tab view mimicking screenshot */}
            <div style={{ display: 'flex', borderBottom: '2px solid #ddd', marginBottom: '16px', gap: '8px' }}>
                <button
                    onClick={() => setCurrentPattiTab('pending')}
                    style={{
                        padding: '10px 24px',
                        fontSize: '13px',
                        fontWeight: '700',
                        backgroundColor: currentPattiTab === 'pending' ? '#3498db' : '#f8f9fa',
                        color: currentPattiTab === 'pending' ? 'white' : '#495057',
                        border: '1px solid #ddd',
                        borderBottom: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        borderRadius: '4px 4px 0 0'
                    }}
                >
                    Pending Patti
                </button>
                <button
                    onClick={() => setCurrentPattiTab('completed')}
                    style={{
                        padding: '10px 24px',
                        fontSize: '13px',
                        fontWeight: '700',
                        backgroundColor: currentPattiTab === 'completed' ? '#3498db' : '#f8f9fa',
                        color: currentPattiTab === 'completed' ? 'white' : '#495057',
                        border: '1px solid #ddd',
                        borderBottom: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        borderRadius: '4px 4px 0 0'
                    }}
                >
                    Completed Patti
                </button>
            </div>

            <div style={{ marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '13px', color: '#666', fontWeight: '600' }}>Showing {entries.length} completed lots</span>
                <button
                    onClick={() => setShowFilters(!showFilters)}
                    style={{ padding: '6px 14px', fontSize: '13px', background: showFilters ? '#e74c3c' : '#3498db', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: '700' }}
                >
                    {showFilters ? '✕ Hide Filters' : '🔍 Filters'}
                </button>
            </div>

            {showFilters && (
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap', padding: '10px', background: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0' }}>
                    {(['broker', 'variety', 'party', 'location'] as const).map(key => (
                        <input key={key} placeholder={key.charAt(0).toUpperCase() + key.slice(1)} value={filters[key]}
                            onChange={e => setFilters({ ...filters, [key]: e.target.value })}
                            style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid #ccc', borderRadius: '4px', width: '140px' }} />
                    ))}
                    <input type="date" value={filters.startDate} onChange={e => setFilters({ ...filters, startDate: e.target.value })} style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid #ccc', borderRadius: '4px' }} />
                    <input type="date" value={filters.endDate} onChange={e => setFilters({ ...filters, endDate: e.target.value })} style={{ padding: '6px 10px', fontSize: '13px', border: '1px solid #ccc', borderRadius: '4px' }} />
                    <button onClick={() => { setActiveCursor(null); setCursorStack([null]); fetchEntries(); }} style={{ padding: '6px 14px', background: '#27ae60', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: '700' }}>Apply</button>
                    <button onClick={() => { setFilters({ broker: '', variety: '', party: '', location: '', startDate: '', endDate: '' }); setActiveCursor(null); setCursorStack([null]); }} style={{ padding: '6px 14px', background: '#95a5a6', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: '700' }}>Clear</button>
                </div>
            )}
            {(() => {
                const groupedEntries: { [date: string]: { [broker: string]: SampleEntry[] } } = {};
                entries.forEach((entry) => {
                    const d = new Date(entry.entryDate);
                    const dateKey = entry.entryDate
                        ? `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`
                        : 'No Date';
                    const brokerKey = entry.brokerName || 'Unknown';
                    if (!groupedEntries[dateKey]) groupedEntries[dateKey] = {};
                    if (!groupedEntries[dateKey][brokerKey]) groupedEntries[dateKey][brokerKey] = [];
                    groupedEntries[dateKey][brokerKey].push(entry);
                });

                if (loading) {
                    return <div style={{ textAlign: 'center', padding: '30px', color: '#888', fontWeight: '600' }}>Loading...</div>;
                }
                if (entries.length === 0) {
                    return (
                        <div style={{ textAlign: 'center', padding: '30px', color: '#888', fontWeight: '600' }}>
                            {currentPattiTab === 'completed' ? 'No completed patti lots found' : 'No completed lots with pending patti found'}
                        </div>
                    );
                }

                return Object.entries(groupedEntries).map(([dateKey, brokerGroups]) => (
                    <div key={dateKey} style={{ marginBottom: '15px' }}>
                        {Object.entries(brokerGroups).sort(([a], [b]) => a.localeCompare(b)).map(([brokerName, brokerEntries], brokerIdx) => {
                            return (
                                <div key={brokerName} style={{ marginBottom: '5px' }}>
                                    {brokerIdx === 0 && (
                                        <div style={{
                                            background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
                                            color: 'white',
                                            padding: '6px 10px',
                                            fontWeight: '700',
                                            fontSize: '14px',
                                            textAlign: 'center',
                                            letterSpacing: '0.5px'
                                        }}>
                                            {dateKey}
                                        </div>
                                    )}
                                    <div style={{
                                        background: '#e8eaf6',
                                        color: '#000',
                                        padding: '3px 10px',
                                        fontWeight: '700',
                                        fontSize: '12px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        borderBottom: '1px solid #c5cae9'
                                    }}>
                                        <span style={{ fontSize: '12px', fontWeight: '800' }}>{brokerIdx + 1}.</span> {brokerName}
                                    </div>
                                    <div style={{ overflowX: 'auto', border: '1px solid #000' }}>
                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', border: '1px solid #000' }}>
                                            <thead>
                                                <tr style={{ background: '#1a237e', color: 'white', borderBottom: '1px solid #000' }}>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '3%' }}>SL No</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '4%' }}>Type</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '4.5%' }}>Bags</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '4%' }}>Pkg</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'left', width: '16%' }}>Party Name</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'left', width: '12%' }}>Paddy Location</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'left', width: '12%' }}>Variety</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '6%' }}>Loaded</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '6%' }}>Balance</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '10%' }}>Progress</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'left', width: '11%' }}>Allotted Supervisor</th>
                                                    <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'left', width: '11%' }}>Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {brokerEntries.map((entry, idx) => {
                                                    const progress = inspectionProgress[entry.id];
                                                    const progressPercentage = progress?.progressPercentage || 0;
                                                    const hasPreviousInspections = progress && progress.previousInspections && progress.previousInspections.length > 0;
                                                    const currentSupervisor = entry.lotAllotment?.supervisor;
                                                    const supervisorName = currentSupervisor ? (currentSupervisor.fullName || currentSupervisor.username) : '-';

                                                    const isRLEntry = entry.entryType === 'DIRECT_LOADED_VEHICLE' || 
                                                                      entry.entryType === 'READY_LORRY' || 
                                                                      (entry as any).originalEntryType === 'DIRECT_LOADED_VEHICLE' || 
                                                                      (entry as any).originalEntryType === 'READY_LORRY';
                                                    const partyLabel = isRLEntry ? (entry.lorryNumber?.toUpperCase() || toTitleCase(entry.partyName) || '-') : (toTitleCase(entry.partyName) || entry.lorryNumber?.toUpperCase() || '-');

                                                    return (
                                                        <React.Fragment key={entry.id}>
                                                            <tr style={{ backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f9f9f9', borderBottom: '1px solid #000' }}>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '700' }}>
                                                                    {idx + 1}
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '700' }}>
                                                                    {(() => {
                                                                        const typeCode = getDisplayedEntryTypeCode(entry);
                                                                        const isResample = isConvertedResampleType(entry);
                                                                        if (isResample) {
                                                                            const orig = getOriginalEntryTypeCode(entry);
                                                                            const conv = getConvertedEntryTypeCode(entry);
                                                                            return (
                                                                                <span style={{ color: getEntryTypeTextColor(orig) }}>
                                                                                    {orig}➡️<span style={{ color: getEntryTypeTextColor(conv) }}>{conv}</span>
                                                                                </span>
                                                                            );
                                                                        }
                                                                        return <span style={{ color: getEntryTypeTextColor(typeCode) }}>{typeCode}</span>;
                                                                    })()}
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '700' }}>{entry.bags}</td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center' }}>{formatPackagingLabel(entry.packaging)}</td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700' }}>
                                                                    <div style={{ color: '#1e3a8a', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => handleOpenDetailModal(entry)}>
                                                                        {partyLabel}
                                                                    </div>
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px' }}>{toTitleCase(entry.location)}</td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px' }}>{entry.variety}</td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '700', color: '#1e3a8a' }}>
                                                                    {progress?.inspectedBags || 0}
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '700', color: (progress?.remainingBags || 0) > 0 ? '#b91c1c' : '#1e293b' }}>
                                                                    {progress?.remainingBags || 0}
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '3px 4px', textAlign: 'center' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', justifyContent: 'center' }}>
                                                                        <div style={{
                                                                            flex: 1,
                                                                            height: '18px',
                                                                            backgroundColor: '#e0e0e0',
                                                                            borderRadius: '9px',
                                                                            overflow: 'hidden',
                                                                            minWidth: '70px'
                                                                        }}>
                                                                            <div style={{
                                                                                height: '100%',
                                                                                width: `${progressPercentage}%`,
                                                                                backgroundColor: getProgressColor(progressPercentage),
                                                                                transition: 'width 0.3s ease',
                                                                                borderRadius: '9px'
                                                                            }} />
                                                                        </div>
                                                                        <span style={{ fontSize: '10px', fontWeight: '600', minWidth: '45px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                                                            {`${progressPercentage.toFixed(0)}%`}
                                                                        </span>
                                                                    </div>
                                                                    {hasPreviousInspections && (
                                                                        <button onClick={() => toggleExpand(entry.id)} style={{ fontSize: '9px', padding: '2px 6px', marginTop: '3px', border: '1px solid #94a3b8', borderRadius: '3px', background: '#f8fafc', cursor: 'pointer', fontWeight: 600, width: '100%' }}>
                                                                            {expandedEntries[entry.id] === true ? '🔼 Hide Lorry' : '🔽 Show Lorry'}
                                                                        </button>
                                                                    )}
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', fontSize: '11px', fontWeight: '700', color: '#333' }}>
                                                                    {supervisorName}
                                                                </td>
                                                                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center' }}>
                                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', width: '100%', position: 'relative' }}>
                                                                        {(() => {
                                                                            const inspections = entry.lotAllotment?.physicalInspections || [];
                                                                            const hasParty = inspections.some((insp: any) => {
                                                                                const ltd = insp.lorryTransitDetail;
                                                                                return ltd && (
                                                                                    (ltd.partyNetWeight && Number(ltd.partyNetWeight) > 0) ||
                                                                                    ltd.partyWbEnabled === 'yes' ||
                                                                                    !!ltd.partyWbName ||
                                                                                    !!ltd.partyWbNo
                                                                                );
                                                                            }) || entry.wbInputType === 'party' || !!entry.partyWbName;

                                                                            if (!hasParty) {
                                                                                return (
                                                                                    <button
                                                                                        onClick={() => {
                                                                                            setSelectedEntryForPatti(entry);
                                                                                            setSelectedPattiInitialMode('mill');
                                                                                            setIsPattiReadOnly(currentPattiTab === 'completed');
                                                                                        }}
                                                                                        style={{
                                                                                            width: '100%',
                                                                                            padding: '3px 4px',
                                                                                            fontSize: '10px',
                                                                                            fontWeight: '700',
                                                                                            backgroundColor: currentPattiTab === 'completed' ? '#3b82f6' : '#27ae60',
                                                                                            color: 'white',
                                                                                            border: 'none',
                                                                                            borderRadius: '3px',
                                                                                            cursor: 'pointer',
                                                                                            textAlign: 'center'
                                                                                        }}
                                                                                    >
                                                                                        {currentPattiTab === 'completed' ? 'View Patti' : 'Patti'}
                                                                                    </button>
                                                                                );
                                                                            }

                                                                            const isMenuOpen = pattiDropdownOpenId === entry.id;
                                                                            return (
                                                                                <div style={{ position: 'relative', width: '100%' }}>
                                                                                    <button
                                                                                        onClick={() => setPattiDropdownOpenId(isMenuOpen ? null : entry.id)}
                                                                                        style={{
                                                                                            width: '100%',
                                                                                            padding: '3px 4px',
                                                                                            fontSize: '10px',
                                                                                            fontWeight: '700',
                                                                                            backgroundColor: currentPattiTab === 'completed' ? '#3b82f6' : '#27ae60',
                                                                                            color: 'white',
                                                                                            border: 'none',
                                                                                            borderRadius: '3px',
                                                                                            cursor: 'pointer',
                                                                                            textAlign: 'center',
                                                                                            display: 'flex',
                                                                                            alignItems: 'center',
                                                                                            justifyContent: 'center',
                                                                                            gap: '3px'
                                                                                        }}
                                                                                    >
                                                                                        <span>{currentPattiTab === 'completed' ? 'View Patti' : 'Patti'}</span>
                                                                                        <span style={{ fontSize: '8px' }}>▼</span>
                                                                                    </button>
                                                                                    {isMenuOpen && (
                                                                                        <div style={{
                                                                                            position: 'absolute',
                                                                                            top: '100%',
                                                                                            right: 0,
                                                                                            zIndex: 999,
                                                                                            background: '#ffffff',
                                                                                            border: '1px solid #cbd5e1',
                                                                                            borderRadius: '4px',
                                                                                            boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
                                                                                            minWidth: '115px',
                                                                                            padding: '3px 0',
                                                                                            marginTop: '2px'
                                                                                        }}>
                                                                                            <button
                                                                                                onClick={() => {
                                                                                                    setPattiDropdownOpenId(null);
                                                                                                    setSelectedEntryForPatti(entry);
                                                                                                    setSelectedPattiInitialMode('mill');
                                                                                                    setIsPattiReadOnly(currentPattiTab === 'completed');
                                                                                                }}
                                                                                                style={{
                                                                                                    width: '100%',
                                                                                                    textAlign: 'left',
                                                                                                    padding: '5px 8px',
                                                                                                    fontSize: '10px',
                                                                                                    fontWeight: '700',
                                                                                                    border: 'none',
                                                                                                    background: 'none',
                                                                                                    color: '#1e293b',
                                                                                                    cursor: 'pointer',
                                                                                                    display: 'flex',
                                                                                                    alignItems: 'center',
                                                                                                    gap: '4px'
                                                                                                }}
                                                                                                onMouseEnter={(e) => (e.currentTarget.style.background = '#f1f5f9')}
                                                                                                onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
                                                                                            >
                                                                                                🏭 Mill WB
                                                                                            </button>
                                                                                            <button
                                                                                                onClick={() => {
                                                                                                    setPattiDropdownOpenId(null);
                                                                                                    setSelectedEntryForPatti(entry);
                                                                                                    setSelectedPattiInitialMode('party');
                                                                                                    setIsPattiReadOnly(currentPattiTab === 'completed');
                                                                                                }}
                                                                                                style={{
                                                                                                    width: '100%',
                                                                                                    textAlign: 'left',
                                                                                                    padding: '5px 8px',
                                                                                                    fontSize: '10px',
                                                                                                    fontWeight: '700',
                                                                                                    border: 'none',
                                                                                                    background: 'none',
                                                                                                    color: '#7c3aed',
                                                                                                    cursor: 'pointer',
                                                                                                    display: 'flex',
                                                                                                    alignItems: 'center',
                                                                                                    gap: '4px'
                                                                                                }}
                                                                                                onMouseEnter={(e) => (e.currentTarget.style.background = '#f5f3ff')}
                                                                                                onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
                                                                                            >
                                                                                                🤝 Party WB
                                                                                            </button>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            );
                                                                        })()}
                                                                        <button
                                                                            onClick={handleActionClick}
                                                                            style={{
                                                                                width: '100%',
                                                                                padding: '3px 4px',
                                                                                fontSize: '10px',
                                                                                fontWeight: '700',
                                                                                backgroundColor: '#27ae60',
                                                                                color: 'white',
                                                                                border: 'none',
                                                                                borderRadius: '3px',
                                                                                cursor: 'pointer',
                                                                                textAlign: 'center'
                                                                            }}
                                                                        >
                                                                            - Advance
                                                                        </button>
                                                                        <button
                                                                            onClick={handleActionClick}
                                                                            style={{
                                                                                width: '100%',
                                                                                padding: '3px 4px',
                                                                                fontSize: '10px',
                                                                                fontWeight: '700',
                                                                                backgroundColor: '#27ae60',
                                                                                color: 'white',
                                                                                border: 'none',
                                                                                borderRadius: '3px',
                                                                                cursor: 'pointer',
                                                                                textAlign: 'center'
                                                                            }}
                                                                        >
                                                                            + Broker Advance
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            </tr>

                                                            {/* Expanded Lorry Trips table block (Collapsible manually) */}
                                                            {expandedEntries[entry.id] === true && hasPreviousInspections && (
                                                                <tr>
                                                                    <td colSpan={12} style={{ padding: '8px', backgroundColor: '#fdf6f0', border: '1px solid #000' }}>
                                                                        {(() => {
                                                                            const getValueWithFallback = (field: 'moisture' | 'cutting' | 'bend', currentIdx: number) => {
                                                                                const currentLorry = (progress.previousInspections[currentIdx]?.lorryNumber || '').trim().toUpperCase();
                                                                                const hasSameLorryPrevious = progress.previousInspections.some((insp: any, i: number) => 
                                                                                    i < currentIdx && (insp.lorryNumber || '').trim().toUpperCase() === currentLorry
                                                                                );
                                                                                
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

                                                                            const getApprovedFullAvgBags = (stages: any, defaultBags: number) => {
                                                                                if (stages.balanced_lot?.approvalStatus === 'approved') return stages.balanced_lot.actualBags || defaultBags;
                                                                                if (stages.full_avg?.approvalStatus === 'approved') return stages.full_avg.actualBags || defaultBags;
                                                                                if (stages.half_lorry?.approvalStatus === 'approved') return stages.half_lorry.actualBags || defaultBags;
                                                                                const keys = Object.keys(stages).filter(k => k.startsWith('nit_avg'));
                                                                                for (const k of keys) {
                                                                                    if (stages[k]?.approvalStatus === 'approved') return stages[k].actualBags || defaultBags;
                                                                                }
                                                                                if (stages.lot_avg?.approvalStatus === 'approved') return stages.lot_avg.actualBags || defaultBags;
                                                                                return defaultBags;
                                                                            };

                                                                            return (
                                                                                <>
                                                                                    <div style={{ fontSize: '12px', fontWeight: '800', marginBottom: '4px', color: '#1a237e' }}>
                                                                                        🚚 LORRY WISE LINKED FINAL RATE DETAIL ({progress.previousInspections.length})
                                                                                    </div>
                                                                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', border: '1px solid #000', backgroundColor: '#ffffff' }}>
                                                                                        <thead>
                                                                                            <tr style={{ backgroundColor: '#f1f5f9', color: '#000', borderBottom: '1px solid #000' }}>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '4%' }}>SL No</th>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '10%' }}>Date</th>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'left', width: '15%' }}>Lorry No</th>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Bags</th>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Moisture</th>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Cutting</th>
                                                                                                <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '9%' }}>Bend</th><th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '10%' }}>Sute</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '10%' }}>Payment Days</th>
                      <th style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700', textAlign: 'center', width: '20%' }}>Final Rate</th>
                                                                                            </tr>
                                                                                        </thead>
                                                                                        <tbody>
                                                                                            {progress.previousInspections.map((insp: any, iIdx: number) => {
                                                                                                const stages = insp.samplingStages || {};
                                                                                                const moistureVal = getValueWithFallback('moisture', iIdx);
                                                                                                const cuttingVal = getValueWithFallback('cutting', iIdx);
                                                                                                const bendVal = getValueWithFallback('bend', iIdx);
 
                                                                                                return (
                                                                                                    <tr key={insp.id || iIdx} style={{ borderBottom: '1px solid #000', backgroundColor: iIdx % 2 === 0 ? '#ffffff' : '#f9f9f9' }}>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>{iIdx + 1}</td>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center' }}>
                                                                                                            {new Date(insp.inspectionDate).toLocaleDateString('en-GB')}
                                                                                                        </td>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', fontWeight: '700' }}>
                                                                                                            {insp.lorryNumber?.toUpperCase() || '-'}
                                                                                                        </td>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>{getApprovedFullAvgBags(stages, insp.bags) || '-'}</td>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>{moistureVal}</td>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>{cuttingVal}</td>
                                                                                                        <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>{bendVal}</td><td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>
                    {insp.linkedPattiRate ? (
                        insp.linkedPattiRate.sute !== undefined && insp.linkedPattiRate.sute !== null
                            ? `Rs ${toNumberText(insp.linkedPattiRate.sute)} / ${insp.linkedPattiRate.suteUnit === 'per_bag' ? 'Bag' : 'Ton'}`
                            : '0'
                    ) : (
                        '-'
                    )}
                </td>
                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center', fontWeight: '600' }}>
                    {insp.linkedPattiRate ? (
                        (() => {
                            // Payment condition comes from the entry's offering/patti that was linked to this trip
                            const payVal = entry.offering?.paymentConditionValue;
                            const payUnit = entry.offering?.paymentConditionUnit || 'Days';
                            const payNum = Number(payVal);
                            const payDisplay = payVal != null && payVal !== '' ? (isFinite(payNum) ? String(parseFloat(payNum.toFixed(2))) : payVal) : '';
                            return payDisplay !== '' ? `${payDisplay} ${payUnit === 'month' ? 'Month' : 'Days'}` : '-';
                        })()
                    ) : (
                        '-'
                    )}
                </td>
                <td style={{ border: '1px solid #000', padding: '4px 3px', textAlign: 'center' }}>
                    {insp.linkedPattiRate ? (
                        <span style={{ color: '#16a34a', fontWeight: '700' }}>
                            Rs {toNumberText(insp.linkedPattiRate.rate)} ({(() => { const t = insp.linkedPattiRate.rateType || 'WB'; return t === 'PD_LOOSE' ? 'PD/Loose' : t === 'MD_LOOSE' ? 'MD/Loose' : String(t).replace(/_/g, '/'); })()})
                        </span>
                    ) : (
                        <span style={{ color: '#d97706', fontWeight: '700' }}>Pending</span>
                    )}
                </td>
                                                                                                    </tr>
                                                                                                );
                                                                                            })}
                                                                                        </tbody>
                                                                                    </table>
                                                                                </>
                                                                            );
                                                                        })()}
                                                                    </td>
                                                                </tr>
                                                            )}
                                                        </React.Fragment>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ));
            })()}

            {/* Cursor Pagination Controls */}
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', marginTop: '12px' }}>
                <button 
                    disabled={cursorStack.length <= 1} 
                    onClick={handlePrevPage} 
                    style={{ 
                        padding: '6px 12px', 
                        border: '1px solid #ddd', 
                        borderRadius: '4px', 
                        cursor: cursorStack.length <= 1 ? 'not-allowed' : 'pointer', 
                        background: cursorStack.length <= 1 ? '#f5f5f5' : 'white',
                        fontWeight: '700',
                        color: '#111827'
                    }}
                >
                    ← Prev
                </button>
                <span style={{ padding: '6px 12px', fontSize: '13px', color: '#111827', fontWeight: '800' }}>
                    Page {cursorStack.length}
                </span>
                <button 
                    disabled={!hasNextPage} 
                    onClick={handleNextPage} 
                    style={{ 
                        padding: '6px 12px', 
                        border: '1px solid #ddd', 
                        borderRadius: '4px', 
                        cursor: !hasNextPage ? 'not-allowed' : 'pointer', 
                        background: !hasNextPage ? '#f5f5f5' : 'white',
                        fontWeight: '700',
                        color: '#111827'
                    }}
                >
                    Next →
                </button>
            </div>
 
            {/* Render Patti Linking Details popup modal */}
            {selectedEntryForDetail && (
                <SampleEntryDetailModal
                    detailEntry={selectedEntryForDetail}
                    detailMode="history"
                    progressiveMode={true}
                    completedLotsOrder={true}
                    onClose={() => setSelectedEntryForDetail(null)}
                    showCollectorLoginPair={true}
                    targetLorryTripId={targetLorryTripId || undefined}
                />
            )}

            {/* Render Patti Calculation Modal */}
            {selectedEntryForPatti && (
                <PattiCalculationModal
                    entry={selectedEntryForPatti}
                    isReadOnly={isPattiReadOnly}
                    initialMode={selectedPattiInitialMode}
                    onClose={() => setSelectedEntryForPatti(null)}
                    onSaved={() => {
                        setSelectedEntryForPatti(null);
                        fetchEntries();
                    }}
                />
            )}
        </div>
    );
};

// Patti Calculation Modal Component
interface PattiCalculationModalProps {
    entry: any;
    isReadOnly: boolean;
    initialMode?: 'mill' | 'party';
    onClose: () => void;
    onSaved: () => void;
}

interface CustomPattiItem {
    id: string;
    label: string;
    amount: number | string;
}

const PattiCalculationModal: React.FC<PattiCalculationModalProps> = ({ entry, isReadOnly, initialMode = 'mill', onClose, onSaved }) => {
    const inspections = entry.lotAllotment?.physicalInspections || [];
    const pattiTrips = inspections.filter((insp: any) => insp.linkedPattiRate != null)
        .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    // Check if Party WB data is present on this lot
    const hasPartyWbAvailable = pattiTrips.some((insp: any) => {
        const ltd = insp.lorryTransitDetail;
        return ltd && (
            (ltd.partyNetWeight && Number(ltd.partyNetWeight) > 0) ||
            ltd.partyWbEnabled === 'yes' ||
            !!ltd.partyWbName ||
            !!ltd.partyWbNo
        );
    }) || entry.wbInputType === 'party' || !!entry.partyWbName;

    // Active Patti Mode: 'mill' or 'party'
    const [pattiMode, setPattiMode] = useState<'mill' | 'party'>(initialMode === 'party' && hasPartyWbAvailable ? 'party' : 'mill');

    const getApprovedFullAvgBags = (stages: any, defaultBags: number) => {
        if (stages.balanced_lot?.approvalStatus === 'approved') return stages.balanced_lot.actualBags || defaultBags;
        if (stages.full_avg?.approvalStatus === 'approved') return stages.full_avg.actualBags || defaultBags;
        if (stages.half_lorry?.approvalStatus === 'approved') return stages.half_lorry.actualBags || defaultBags;
        const keys = Object.keys(stages).filter(k => k.startsWith('nit_avg'));
        for (const k of keys) {
            if (stages[k]?.approvalStatus === 'approved') return stages[k].actualBags || defaultBags;
        }
        if (stages.lot_avg?.approvalStatus === 'approved') return stages.lot_avg.actualBags || defaultBags;
        return defaultBags;
    };

    // Additions & Deductions & Per-Lorry Packaging State
    const savedPatti = entry.pattiRecord || {};
    const savedPartyPatti = savedPatti.partyPatti || {};
    const initialLorryPackagings = savedPatti.lorryPackagings || {};
    const pkgKg = Number(String(entry.packaging || '75').replace(/[^0-9.]/g, '')) || 75;

    const [lorryPackagings] = useState<{ [key: string]: number }>(() => {
        const initial: { [key: string]: number } = {};
        pattiTrips.forEach((insp: any) => {
            if (initialLorryPackagings[insp.id] !== undefined) {
                initial[insp.id] = Number(initialLorryPackagings[insp.id]);
            } else {
                const lorryPkg = insp.sampleEntry?.packaging || entry.packaging || '75';
                initial[insp.id] = Number(String(lorryPkg).replace(/[^0-9.]/g, '')) || 75;
            }
        });
        return initial;
    });

    // Extract offering rates & units (fallback to defaults: Hamali 12/bag, Brokerage 11/qtl, LF 0/bag)
    const offeringHamali = entry.offering?.finalHamali2 ?? entry.offering?.finalHamali ?? entry.offering?.hamali2 ?? entry.offering?.hamali;
    const offeringHamaliUnit = entry.offering?.finalHamaliUnit2 ?? entry.offering?.finalHamaliUnit ?? entry.offering?.hamaliUnit2 ?? entry.offering?.hamaliUnit;
    const defaultHamaliRate = savedPatti.hamaliRate !== undefined && savedPatti.hamaliRate !== null 
        ? Number(savedPatti.hamaliRate) 
        : (offeringHamali !== undefined && offeringHamali !== null && !isNaN(Number(offeringHamali)) ? Number(offeringHamali) : 12);
    const defaultHamaliUnit = savedPatti.hamaliUnit || offeringHamaliUnit || 'per_bag';

    const offeringBrokerage = entry.offering?.finalBrokerage2 ?? entry.offering?.finalBrokerage ?? entry.offering?.brokerage2 ?? entry.offering?.brokerage;
    const offeringBrokerageUnit = entry.offering?.finalBrokerageUnit2 ?? entry.offering?.finalBrokerageUnit ?? entry.offering?.brokerageUnit2 ?? entry.offering?.brokerageUnit;
    const defaultBrokerageRate = savedPatti.brokerageRate !== undefined && savedPatti.brokerageRate !== null 
        ? Number(savedPatti.brokerageRate) 
        : (offeringBrokerage !== undefined && offeringBrokerage !== null && !isNaN(Number(offeringBrokerage)) ? Number(offeringBrokerage) : 11);
    const defaultBrokerageUnit = savedPatti.brokerageUnit || offeringBrokerageUnit || 'per_qtl';

    const offeringLf = entry.offering?.finalLf2 ?? entry.offering?.finalLf ?? entry.offering?.lf2 ?? entry.offering?.lf;
    const offeringLfUnit = entry.offering?.finalLfUnit2 ?? entry.offering?.finalLfUnit ?? entry.offering?.lfUnit2 ?? entry.offering?.lfUnit;
    const defaultLfRate = savedPatti.lfRate !== undefined && savedPatti.lfRate !== null 
        ? Number(savedPatti.lfRate) 
        : (offeringLf !== undefined && offeringLf !== null && !isNaN(Number(offeringLf)) ? Number(offeringLf) : 0);
    const defaultLfUnit = savedPatti.lfUnit || offeringLfUnit || 'per_bag';

    const offeringEgb = entry.offering?.finalEgbValue2 ?? entry.offering?.finalEgbValue ?? entry.offering?.egbValue2 ?? entry.offering?.egbValue;
    const offeringEgbType = entry.offering?.finalEgbType2 ?? entry.offering?.finalEgbType ?? entry.offering?.egbType2 ?? entry.offering?.egbType;
    const defaultEgbRate = savedPatti.egbRate !== undefined && savedPatti.egbRate !== null
        ? Number(savedPatti.egbRate)
        : (offeringEgb !== undefined && offeringEgb !== null && !isNaN(Number(offeringEgb)) ? Number(offeringEgb) : 0);
    const defaultShowEgb = savedPatti.showEgb !== undefined
        ? savedPatti.showEgb
        : (offeringEgbType === 'purchase' || Number(offeringEgb) > 0);

    // Extract CD (Cash Discount) from offering or saved patti
    const offeringCd = entry.offering?.finalCdValue2 ?? entry.offering?.finalCdValue ?? entry.offering?.cdValue2 ?? entry.offering?.cdValue;
    const offeringCdEnabled = entry.offering?.cdEnabled === true || entry.offering?.cdEnabled === 'true' || (offeringCd !== undefined && offeringCd !== null && Number(offeringCd) > 0);
    const defaultCdRate = savedPatti.cdRate !== undefined && savedPatti.cdRate !== null
        ? Number(savedPatti.cdRate)
        : (offeringCd !== undefined && offeringCd !== null && !isNaN(Number(offeringCd)) ? Number(offeringCd) : 0);
    const defaultShowCd = savedPatti.showCd !== undefined
        ? savedPatti.showCd
        : (defaultCdRate > 0 || (offeringCdEnabled && defaultCdRate > 0));

    // Separate states for Mill WB vs Party WB
    const [millHamaliRate] = useState<number>(defaultHamaliRate);
    const [millHamaliUnit] = useState<string>(defaultHamaliUnit);
    const [millBrokerageRate] = useState<number>(defaultBrokerageRate);
    const [millBrokerageUnit] = useState<string>(defaultBrokerageUnit);
    const [millLfRate] = useState<number>(defaultLfRate);
    const [millLfUnit] = useState<string>(defaultLfUnit);
    const [millEgbRate, setMillEgbRate] = useState<number>(defaultEgbRate);
    const [showMillEgb, setShowMillEgb] = useState<boolean>(defaultShowEgb);
    const [millCdRate, setMillCdRate] = useState<number>(defaultCdRate);
    const [showMillCd, setShowMillCd] = useState<boolean>(defaultShowCd);
    const [showMarketFeesModal, setShowMarketFeesModal] = useState<boolean>(false);
    const [showCheckPostModal, setShowCheckPostModal] = useState<boolean>(false);
    const [showBankLoanModal, setShowBankLoanModal] = useState<boolean>(false);

    const initialLfAdvanceBrk = pattiTrips.reduce((sum: number, trip: any) => {
        const adv = Number(trip.lorryFreight?.lfAdvanceBrk || trip.lfAdvanceBrk || 0);
        return sum + (isNaN(adv) ? 0 : adv);
    }, 0);
    const defaultLfAdvanceBrk = savedPatti.lfAdvanceBrk !== undefined && savedPatti.lfAdvanceBrk !== null
        ? Number(savedPatti.lfAdvanceBrk)
        : initialLfAdvanceBrk;
    const defaultShowLfAdvanceBrk = savedPatti.showLfAdvanceBrk !== undefined
        ? savedPatti.showLfAdvanceBrk
        : (defaultLfAdvanceBrk > 0);

    const [millLfAdvanceBrk, setMillLfAdvanceBrk] = useState<number>(defaultLfAdvanceBrk);
    const [showMillLfAdvanceBrk, setShowMillLfAdvanceBrk] = useState<boolean>(defaultShowLfAdvanceBrk);
    const [millLessWb, setMillLessWb] = useState<number>(savedPatti.lessWb !== undefined ? Number(savedPatti.lessWb) : 0);
    const [millDfRate, setMillDfRate] = useState<number>(() => {
        if (savedPatti.dfRate !== undefined && savedPatti.dfRate !== null) return Number(savedPatti.dfRate);
        return 0.3;
    });
    const [showMillLessDf, setShowMillLessDf] = useState<boolean>(savedPatti.showLessDf !== undefined ? savedPatti.showLessDf : (savedPatti.lessDf !== undefined && savedPatti.lessDf !== null ? Number(savedPatti.lessDf) > 0 : true));
    const [showMillLessWb, setShowMillLessWb] = useState<boolean>(savedPatti.showLessWb !== undefined ? savedPatti.showLessWb : (savedPatti.lessWb !== undefined && savedPatti.lessWb !== null ? Number(savedPatti.lessWb) > 0 : true));
    const [millCustomAdditions, setMillCustomAdditions] = useState<CustomPattiItem[]>(() => {
        if (Array.isArray(savedPatti.customAdditions) && savedPatti.customAdditions.length > 0) {
            return savedPatti.customAdditions.map((item: any, idx: number) => ({
                id: item.id || `add-${idx}-${Date.now()}`,
                label: item.label || '',
                amount: item.amount !== undefined ? item.amount : ''
            }));
        }
        return [];
    });
    const [millCustomDeductions, setMillCustomDeductions] = useState<CustomPattiItem[]>(() => {
        if (Array.isArray(savedPatti.customDeductions) && savedPatti.customDeductions.length > 0) {
            return savedPatti.customDeductions.map((item: any, idx: number) => ({
                id: item.id || `less-${idx}-${Date.now()}`,
                label: item.label || '',
                amount: item.amount !== undefined ? item.amount : ''
            }));
        }
        return [];
    });

    const partyDefaultEgbRate = savedPartyPatti.egbRate !== undefined && savedPartyPatti.egbRate !== null
        ? Number(savedPartyPatti.egbRate)
        : defaultEgbRate;
    const partyDefaultShowEgb = savedPartyPatti.showEgb !== undefined
        ? savedPartyPatti.showEgb
        : defaultShowEgb;
    const partyDefaultCdRate = savedPartyPatti.cdRate !== undefined && savedPartyPatti.cdRate !== null
        ? Number(savedPartyPatti.cdRate)
        : defaultCdRate;
    const partyDefaultShowCd = savedPartyPatti.showCd !== undefined
        ? savedPartyPatti.showCd
        : defaultShowCd;

    const [partyHamaliRate] = useState<number>(savedPartyPatti.hamaliRate !== undefined ? Number(savedPartyPatti.hamaliRate) : defaultHamaliRate);
    const [partyHamaliUnit] = useState<string>(savedPartyPatti.hamaliUnit || defaultHamaliUnit);
    const [partyBrokerageRate] = useState<number>(savedPartyPatti.brokerageRate !== undefined ? Number(savedPartyPatti.brokerageRate) : defaultBrokerageRate);
    const [partyBrokerageUnit] = useState<string>(savedPartyPatti.brokerageUnit || defaultBrokerageUnit);
    const [partyLfRate] = useState<number>(savedPartyPatti.lfRate !== undefined ? Number(savedPartyPatti.lfRate) : defaultLfRate);
    const [partyLfUnit] = useState<string>(savedPartyPatti.lfUnit || defaultLfUnit);
    const [partyEgbRate, setPartyEgbRate] = useState<number>(partyDefaultEgbRate);
    const [showPartyEgb, setShowPartyEgb] = useState<boolean>(partyDefaultShowEgb);
    const [partyCdRate, setPartyCdRate] = useState<number>(partyDefaultCdRate);
    const [showPartyCd, setShowPartyCd] = useState<boolean>(partyDefaultShowCd);
    const [partyLfAdvanceBrk, setPartyLfAdvanceBrk] = useState<number>(savedPartyPatti.lfAdvanceBrk !== undefined ? Number(savedPartyPatti.lfAdvanceBrk) : defaultLfAdvanceBrk);
    const [showPartyLfAdvanceBrk, setShowPartyLfAdvanceBrk] = useState<boolean>(savedPartyPatti.showLfAdvanceBrk !== undefined ? savedPartyPatti.showLfAdvanceBrk : defaultShowLfAdvanceBrk);
    const [partyLessWb, setPartyLessWb] = useState<number>(savedPartyPatti.lessWb !== undefined ? Number(savedPartyPatti.lessWb) : 0);
    const [partyDfRate, setPartyDfRate] = useState<number>(() => {
        if (savedPartyPatti.dfRate !== undefined && savedPartyPatti.dfRate !== null) return Number(savedPartyPatti.dfRate);
        return 0.3;
    });
    const [showPartyLessDf, setShowPartyLessDf] = useState<boolean>(savedPartyPatti.showLessDf !== undefined ? savedPartyPatti.showLessDf : (savedPartyPatti.lessDf !== undefined && savedPartyPatti.lessDf !== null ? Number(savedPartyPatti.lessDf) > 0 : true));
    const [showPartyLessWb, setShowPartyLessWb] = useState<boolean>(savedPartyPatti.showLessWb !== undefined ? savedPartyPatti.showLessWb : (savedPartyPatti.lessWb !== undefined && savedPartyPatti.lessWb !== null ? Number(savedPartyPatti.lessWb) > 0 : true));
    const [partyCustomAdditions, setPartyCustomAdditions] = useState<CustomPattiItem[]>(() => {
        if (Array.isArray(savedPartyPatti.customAdditions) && savedPartyPatti.customAdditions.length > 0) {
            return savedPartyPatti.customAdditions.map((item: any, idx: number) => ({
                id: item.id || `p-add-${idx}-${Date.now()}`,
                label: item.label || '',
                amount: item.amount !== undefined ? item.amount : ''
            }));
        }
        return [];
    });
    const [partyCustomDeductions, setPartyCustomDeductions] = useState<CustomPattiItem[]>(() => {
        if (Array.isArray(savedPartyPatti.customDeductions) && savedPartyPatti.customDeductions.length > 0) {
            return savedPartyPatti.customDeductions.map((item: any, idx: number) => ({
                id: item.id || `p-less-${idx}-${Date.now()}`,
                label: item.label || '',
                amount: item.amount !== undefined ? item.amount : ''
            }));
        }
        return [];
    });

    // Active mode getters & setters
    const hamaliRate = pattiMode === 'party' ? partyHamaliRate : millHamaliRate;
    const hamaliUnit = pattiMode === 'party' ? partyHamaliUnit : millHamaliUnit;
    const brokerageRate = pattiMode === 'party' ? partyBrokerageRate : millBrokerageRate;
    const brokerageUnit = pattiMode === 'party' ? partyBrokerageUnit : millBrokerageUnit;
    const lfRate = pattiMode === 'party' ? partyLfRate : millLfRate;
    const lfUnit = pattiMode === 'party' ? partyLfUnit : millLfUnit;

    const egbRate = pattiMode === 'party' ? partyEgbRate : millEgbRate;
    const setEgbRate = (val: number) => (pattiMode === 'party' ? setPartyEgbRate(val) : setMillEgbRate(val));

    const showEgb = pattiMode === 'party' ? showPartyEgb : showMillEgb;
    const setShowEgb = (val: boolean) => (pattiMode === 'party' ? setShowPartyEgb(val) : setShowMillEgb(val));

    const cdRate = pattiMode === 'party' ? partyCdRate : millCdRate;
    const setCdRate = (val: number) => (pattiMode === 'party' ? setPartyCdRate(val) : setMillCdRate(val));

    const showCd = pattiMode === 'party' ? showPartyCd : showMillCd;
    const setShowCd = (val: boolean) => (pattiMode === 'party' ? setShowPartyCd(val) : setShowMillCd(val));

    const lfAdvanceBrk = pattiMode === 'party' ? partyLfAdvanceBrk : millLfAdvanceBrk;
    const setLfAdvanceBrk = (val: number) => (pattiMode === 'party' ? setPartyLfAdvanceBrk(val) : setMillLfAdvanceBrk(val));

    const showLfAdvanceBrk = pattiMode === 'party' ? showPartyLfAdvanceBrk : showMillLfAdvanceBrk;
    const setShowLfAdvanceBrk = (val: boolean) => (pattiMode === 'party' ? setShowPartyLfAdvanceBrk(val) : setShowMillLfAdvanceBrk(val));

    const dfRate = pattiMode === 'party' ? partyDfRate : millDfRate;
    const setDfRate = (val: number) => (pattiMode === 'party' ? setPartyDfRate(val) : setMillDfRate(val));

    const lessWb = pattiMode === 'party' ? partyLessWb : millLessWb;
    const setLessWb = (val: number) => (pattiMode === 'party' ? setPartyLessWb(val) : setMillLessWb(val));

    const showLessDf = pattiMode === 'party' ? showPartyLessDf : showMillLessDf;
    const setShowLessDf = (val: boolean) => (pattiMode === 'party' ? setShowPartyLessDf(val) : setShowMillLessDf(val));

    const showLessWb = pattiMode === 'party' ? showPartyLessWb : showMillLessWb;
    const setShowLessWb = (val: boolean) => (pattiMode === 'party' ? setShowPartyLessWb(val) : setShowMillLessWb(val));

    const customAdditions = pattiMode === 'party' ? partyCustomAdditions : millCustomAdditions;
    const setCustomAdditions = (updater: any) => (pattiMode === 'party' ? setPartyCustomAdditions(updater) : setMillCustomAdditions(updater));

    const customDeductions = pattiMode === 'party' ? partyCustomDeductions : millCustomDeductions;
    const setCustomDeductions = (updater: any) => (pattiMode === 'party' ? setPartyCustomDeductions(updater) : setMillCustomDeductions(updater));

    const resolveLotTypeDisplay = () => {
        if (pattiMode === 'party') {
            return 'Party WB';
        }
        const tripType = pattiTrips.find((t: any) => t.linkedPattiRate?.rateType)?.linkedPattiRate?.rateType;
        const offeringType = entry.offering?.finalBaseRateType2 ||
            entry.offering?.finalBaseRateType ||
            entry.offering?.baseRateType ||
            entry.offering?.offerBaseRateType;
        const rawType = tripType || offeringType || entry.baseRateType || entry.rateType || entry.sampleType || '';
        
        const normalized = String(rawType).trim().toUpperCase();
        if (normalized === 'PD_WB' || normalized === 'PD/WB') return 'PD/WB';
        if (normalized === 'PD_LOOSE' || normalized === 'PD/LOOSE' || normalized === 'PD_LOOS') return 'PD/Loose';
        if (normalized === 'WB' || normalized === 'MILL_WB') return 'WB';
        if (normalized === 'PD' || normalized === 'PARTY_WB' || normalized === 'PARTY') return 'PD';
        if (normalized === 'LOOSE' || normalized === 'LOOS') return 'Loose';
        if (normalized) return normalized.replace(/_/g, '/');
        return entry.wbInputType === 'party' ? 'PD' : 'WB';
    };

    const handleAddAdditionRow = () => {
        setCustomAdditions((prev: any[]) => [...prev, { id: `add-${Date.now()}`, label: '', amount: '' }]);
    };

    const handleRemoveAdditionRow = (id: string) => {
        setCustomAdditions((prev: any[]) => prev.filter((r: any) => r.id !== id));
    };

    const handleUpdateAdditionRow = (id: string, field: 'label' | 'amount', value: any) => {
        setCustomAdditions((prev: any[]) => prev.map((r: any) => r.id === id ? { ...r, [field]: value } : r));
    };

    const handleAddDeductionRow = () => {
        setCustomDeductions((prev: any[]) => [...prev, { id: `less-${Date.now()}`, label: '', amount: '' }]);
    };

    const handleRemoveDeductionRow = (id: string) => {
        setCustomDeductions((prev: any[]) => prev.filter((r: any) => r.id !== id));
    };

    const handleUpdateDeductionRow = (id: string, field: 'label' | 'amount', value: any) => {
        setCustomDeductions((prev: any[]) => prev.map((r: any) => r.id === id ? { ...r, [field]: value } : r));
    };

    // Calculate totals dynamically based on current pattiMode (Mill WB vs Party WB)
    const calculatedTrips = pattiTrips.map((insp: any) => {
        const bags = Number(getApprovedFullAvgBags(insp.samplingStages || {}, insp.bags) || 0);
        const ltd = insp.lorryTransitDetail || {};

        let netWt = 0;
        let sute = 0;
        let shoot = 0;
        let suteNetWt = 0;
        let unloadingDate: any = null;

        if (pattiMode === 'party') {
            netWt = Number(ltd.partyNetWeight || ltd.netWeight || 0);
            sute = Number(ltd.partySute !== undefined && ltd.partySute !== null ? ltd.partySute : (insp.linkedPattiRate?.sute ?? ltd.sute ?? 0));
            shoot = Math.round(sute * bags);
            suteNetWt = Math.round(Math.max(0, netWt - shoot));
            unloadingDate = ltd.partyWbDate || ltd.placeDate || ltd.wbDate || insp.inspectionDate;
        } else {
            netWt = Number(ltd.netWeight || 0);
            sute = Number(insp.linkedPattiRate?.sute !== undefined && insp.linkedPattiRate?.sute !== null ? insp.linkedPattiRate.sute : (ltd.sute ?? 0));
            shoot = Math.round(sute * bags);
            suteNetWt = Math.round(Math.max(0, netWt - shoot));
            unloadingDate = ltd.placeDate || ltd.wbDate || insp.inspectionDate;
        }

        const rate = Number(insp.linkedPattiRate?.rate || 0);
        const lorryPkgDefault = insp.sampleEntry?.packaging || entry.packaging || '75';
        const kg = lorryPackagings[insp.id] || Number(String(lorryPkgDefault).replace(/[^0-9.]/g, '')) || 75;
        const amount = Math.round((suteNetWt * rate) / kg);

        return {
            id: insp.id,
            unloadingDate,
            bags,
            kg,
            variety: entry.variety,
            netWt,
            shoot,
            suteNetWt,
            rate,
            amount,
            lorryNo: insp.lorryNumber?.toUpperCase() || '-'
        };
    });

    const totalBags = calculatedTrips.reduce((sum, t) => sum + t.bags, 0);
    const totalNetWt = calculatedTrips.reduce((sum, t) => sum + t.netWt, 0);
    const totalShoot = Math.round(calculatedTrips.reduce((sum, t) => sum + t.shoot, 0));
    const totalSuteNetWt = Math.round(calculatedTrips.reduce((sum, t) => sum + t.suteNetWt, 0));
    const totalLorryAmount = calculatedTrips.reduce((sum, t) => sum + t.amount, 0);

    // Helper to calculate Market Fees for a specific trip
    const getTripMarketFees = (insp: any, calcTrip?: any) => {
        const lpr = insp.linkedPattiRate || {};
        const off = entry.offering || {};
        const mValRaw = lpr.marketPriceValue !== undefined && lpr.marketPriceValue !== null && String(lpr.marketPriceValue).trim() !== ''
            ? lpr.marketPriceValue
            : (off.finalMarketPriceValue2 ?? off.finalMarketPriceValue ?? off.marketPriceValue2 ?? off.marketPriceValue);
        const mUnit = lpr.marketPriceUnit || off.finalMarketPriceUnit2 || off.finalMarketPriceUnit || off.marketPriceUnit2 || off.marketPriceUnit || 'percentage';
        const mEnabled = lpr.marketPrice === true || lpr.marketPrice === 'true' || off.marketPrice === true || off.marketPrice === 'true';

        if (!mEnabled && (mValRaw === undefined || mValRaw === null || String(mValRaw).trim() === '')) {
            return 0;
        }

        const numVal = Number(mValRaw) || 0;
        if (numVal <= 0) return 0;

        const tripAmount = calcTrip?.amount || 0;
        const tripBags = calcTrip?.bags || 0;
        const tripNetWt = calcTrip?.netWt || 0;

        if (mUnit === 'percentage') {
            return Math.round((tripAmount * numVal) / 100);
        } else if (mUnit === 'per_bag') {
            return Math.round(tripBags * numVal);
        } else if (mUnit === 'per_qtl' || mUnit === 'per_quintal') {
            return Math.round((tripNetWt / 100) * numVal);
        } else {
            // 'lumps'
            return Math.round(numVal);
        }
    };

    const totalMarketFeesAmount = pattiTrips.reduce((sum: number, insp: any) => {
        const ct = calculatedTrips.find((t: any) => t.id === insp.id);
        return sum + getTripMarketFees(insp, ct);
    }, 0);

    // Helper to calculate Check Post for a specific trip
    const getTripCheckPost = (insp: any, calcTrip?: any) => {
        const lpr = insp.linkedPattiRate || {};
        const off = entry.offering || {};
        const cpValRaw = lpr.checkPostValue !== undefined && lpr.checkPostValue !== null && String(lpr.checkPostValue).trim() !== ''
            ? lpr.checkPostValue
            : (off.finalCheckPostValue2 ?? off.finalCheckPostValue ?? off.checkPostValue2 ?? off.checkPostValue);
        const cpUnit = lpr.checkPostUnit || off.finalCheckPostUnit2 || off.finalCheckPostUnit || off.checkPostUnit2 || off.checkPostUnit || 'lumps';
        const cpEnabled = lpr.checkPost === true || lpr.checkPost === 'true' || off.checkPost === true || off.checkPost === 'true';

        if (!cpEnabled && (cpValRaw === undefined || cpValRaw === null || String(cpValRaw).trim() === '')) {
            return 0;
        }

        const numVal = Number(cpValRaw) || 0;
        if (numVal <= 0) return 0;

        const tripAmount = calcTrip?.amount || 0;
        const tripBags = calcTrip?.bags || 0;
        const tripNetWt = calcTrip?.netWt || 0;

        if (cpUnit === 'percentage') {
            return Math.round((tripAmount * numVal) / 100);
        } else if (cpUnit === 'per_bag') {
            return Math.round(tripBags * numVal);
        } else if (cpUnit === 'per_qtl' || cpUnit === 'per_quintal') {
            return Math.round((tripNetWt / 100) * numVal);
        } else {
            // 'lumps'
            return Math.round(numVal);
        }
    };

    const totalCheckPostAmount = pattiTrips.reduce((sum: number, insp: any) => {
        const ct = calculatedTrips.find((t: any) => t.id === insp.id);
        return sum + getTripCheckPost(insp, ct);
    }, 0);

    // Hamali calculation: if per_qtl -> (totalNetWt / 100) * rate, if per_bag -> totalBags * rate
    const hamaliAmount = Number((
        hamaliUnit === 'per_qtl'
            ? ((totalNetWt / 100) * hamaliRate)
            : (totalBags * hamaliRate)
    ).toFixed(2));

    // Brokerage calculation: if per_qtl -> (totalNetWt / 100) * rate, if per_bag -> totalBags * rate
    const brokerageAmount = Number((
        brokerageUnit === 'per_bag'
            ? (totalBags * brokerageRate)
            : ((totalNetWt / 100) * brokerageRate)
    ).toFixed(2));

    // LF calculation: if per_qtl -> (totalNetWt / 100) * rate, if per_bag -> totalBags * rate
    const lfAmount = Number((
        lfUnit === 'per_qtl'
            ? ((totalNetWt / 100) * lfRate)
            : (totalBags * lfRate)
    ).toFixed(2));

    const egbAmount = Number((totalBags * (Number(egbRate) || 0)).toFixed(2));

    const dfAmount = Math.round(totalBags * (Number(dfRate) || 0));

    const totalCustomAdditions = customAdditions.reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0);
    const totalCustomDeductions = customDeductions.reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0);

    const totalAdditions = Number((hamaliAmount + brokerageAmount + lfAmount + totalMarketFeesAmount + totalCheckPostAmount + (showEgb ? egbAmount : 0) + totalCustomAdditions).toFixed(2));
    const cdAmount = showCd && Number(cdRate) > 0 ? Math.round((totalLorryAmount + totalAdditions) * (Number(cdRate) / 100)) : 0;
    const totalDeductions = Number(((showCd ? cdAmount : 0) + (showLessDf ? dfAmount : 0) + (showLessWb ? Number(lessWb) : 0) + (showLfAdvanceBrk ? Number(lfAdvanceBrk) : 0) + totalCustomDeductions).toFixed(2));
    const grandTotal = Math.round(totalLorryAmount + totalAdditions - totalDeductions);

    // Left side stats
    const avgWbPerBag = totalBags > 0 ? (totalNetWt / totalBags).toFixed(2) : '0';
    const avgRate = totalSuteNetWt > 0 ? Math.round((grandTotal / totalSuteNetWt) * pkgKg) : 0;

    const [isSavingPatti, setIsSavingPatti] = useState(false);

    const handleSave = async () => {
        if (isSavingPatti) return;
        try {
            setIsSavingPatti(true);
            const token = localStorage.getItem('token');
            await axios.post(`${API_URL}/sample-entries/${entry.id}/patti`, {
                pattiMode,
                hamaliRate,
                hamaliUnit,
                hamaliAmount,
                brokerageRate,
                brokerageUnit,
                brokerageAmount,
                lfRate,
                lfUnit,
                lfAmount,
                marketFeesAmount: totalMarketFeesAmount,
                checkPostAmount: totalCheckPostAmount,
                egbRate: showEgb ? egbRate : 0,
                egbAmount: showEgb ? egbAmount : 0,
                showEgb,
                customAdditions,
                cdRate: showCd ? cdRate : 0,
                cdAmount: showCd ? cdAmount : 0,
                showCd,
                lessDf: showLessDf ? dfAmount : 0,
                dfRate: showLessDf ? dfRate : 0,
                lessWb: showLessWb ? lessWb : 0,
                showLessDf,
                showLessWb,
                lfAdvanceBrk: showLfAdvanceBrk ? lfAdvanceBrk : 0,
                showLfAdvanceBrk,
                customDeductions,
                totalAmount: totalLorryAmount,
                grandTotal,
                avgWbPerBag: Number(avgWbPerBag),
                avgRate,
                lorryPackagings
            }, {
                headers: { Authorization: `Bearer ${token}` }
            });
            toast.success(`${pattiMode === 'party' ? 'Party WB' : 'Mill WB'} Patti saved successfully!`);
            onSaved();
        } catch (err: any) {
            console.error('Error saving patti:', err);
            toast.error(err.response?.data?.error || 'Failed to save Patti Record');
        } finally {
            setIsSavingPatti(false);
        }
    };

    const handlePrint = () => {
        window.print();
    };

    // Find party WB name for header if available
    const firstPartyWbName = pattiTrips.find((t: any) => t.lorryTransitDetail?.partyWbName)?.lorryTransitDetail?.partyWbName || entry.partyWbName;

    return (
        <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1050
        }}>
            <style dangerouslySetInnerHTML={{ __html: `
                @media print {
                    body * {
                        visibility: hidden;
                    }
                    .patti-print-area, .patti-print-area * {
                        visibility: visible;
                    }
                    .patti-print-area {
                        position: absolute;
                        left: 0;
                        top: 0;
                        width: 100% !important;
                        max-width: 100% !important;
                        box-shadow: none !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }
                    .no-print {
                        display: none !important;
                    }
                }
            `}} />
            
            <div className="patti-print-area" style={{
                backgroundColor: 'white',
                padding: '24px',
                borderRadius: '8px',
                width: '92%',
                maxWidth: '920px',
                maxHeight: '92vh',
                overflowY: 'auto',
                boxShadow: '0 4px 20px rgba(0,0,0,0.15)'
            }}>
                {/* Patti Mode Selector Tabs (No-Print) */}
                <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc', padding: '8px 12px', borderRadius: '6px', marginBottom: '14px', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '13px', fontWeight: '800', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>Patti Mode:</span>
                        <span style={{ fontSize: '12px', color: pattiMode === 'party' ? '#7c3aed' : '#2563eb', fontWeight: '800' }}>
                            {pattiMode === 'party' ? '🤝 Party WB Patti' : '🏭 Mill WB Patti'}
                        </span>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                            type="button"
                            onClick={() => setPattiMode('mill')}
                            style={{
                                padding: '5px 14px',
                                fontSize: '12px',
                                fontWeight: '700',
                                borderRadius: '4px',
                                border: pattiMode === 'mill' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                                background: pattiMode === 'mill' ? '#eff6ff' : '#ffffff',
                                color: pattiMode === 'mill' ? '#1d4ed8' : '#64748b',
                                cursor: 'pointer'
                            }}
                        >
                            🏭 Mill WB Patti
                        </button>
                        <button
                            type="button"
                            disabled={!hasPartyWbAvailable}
                            onClick={() => setPattiMode('party')}
                            title={!hasPartyWbAvailable ? 'Party WB details not entered for this lot' : 'View Party WB Patti'}
                            style={{
                                padding: '5px 14px',
                                fontSize: '12px',
                                fontWeight: '700',
                                borderRadius: '4px',
                                border: pattiMode === 'party' ? '2px solid #7c3aed' : '1px solid #cbd5e1',
                                background: pattiMode === 'party' ? '#f5f3ff' : '#ffffff',
                                color: pattiMode === 'party' ? '#6d28d9' : (hasPartyWbAvailable ? '#64748b' : '#94a3b8'),
                                cursor: hasPartyWbAvailable ? 'pointer' : 'not-allowed',
                                opacity: hasPartyWbAvailable ? 1 : 0.6
                            }}
                        >
                            🤝 Party WB Patti {hasPartyWbAvailable ? '' : '(N/A)'}
                        </button>
                    </div>
                </div>

                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px dashed #333', paddingBottom: '12px', marginBottom: '16px' }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '20px', color: '#111827', fontWeight: '800', letterSpacing: '0.5px' }}>
                            KBD {pattiMode === 'party' ? <span style={{ fontSize: '14px', color: '#7c3aed', fontWeight: '700' }}>(Party WB Patti)</span> : null}
                        </h2>
                        <div style={{ fontSize: '13px', color: '#4b5563', marginTop: '4px', fontWeight: '600' }}>
                            Party: <span style={{ color: '#111827' }}>{entry.partyName}</span> | Location: <span style={{ color: '#111827' }}>{entry.location}</span>
                            {(() => {
                                const bName = entry.broker || entry.brokerName || entry.sampleEntry?.broker || entry.sampleEntry?.brokerName;
                                if (!bName) return null;
                                return (
                                    <span> | Broker: <span style={{ color: '#111827' }}>{bName}</span></span>
                                );
                            })()}
                            {pattiMode === 'party' && firstPartyWbName && (
                                <span style={{ marginLeft: '8px', color: '#7c3aed', fontWeight: '700' }}>
                                    | Party WB: {firstPartyWbName}
                                </span>
                            )}
                        </div>
                    </div>
                    <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                        <span style={{ display: 'block', fontSize: '13px', fontWeight: '700', color: '#374151' }}>Date: {new Date().toLocaleDateString('en-GB')}</span>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px' }}>
                            <span style={{ fontSize: '12px', fontWeight: '700', backgroundColor: '#e5e7eb', padding: '2px 8px', borderRadius: '4px', display: 'inline-block' }}>
                                Pkg: {entry.packaging || 75} Kg
                            </span>
                            <span style={{ fontSize: '12px', fontWeight: '700', backgroundColor: pattiMode === 'party' ? '#f3e8ff' : '#dbeafe', color: pattiMode === 'party' ? '#6b21a8' : '#1e40af', padding: '2px 8px', borderRadius: '4px', display: 'inline-block' }}>
                                Type: {resolveLotTypeDisplay()}
                            </span>
                            {/* Market Fees Link */}
                            <button
                                type="button"
                                onClick={() => setShowMarketFeesModal(true)}
                                style={{
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    backgroundColor: '#ecfdf5',
                                    color: '#059669',
                                    border: '1px solid #a7f3d0',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    textDecoration: 'underline'
                                }}
                                title="Click to view Market Fees by Lorry Number"
                            >
                                🏷️ Market Fees
                            </button>
                            {/* Check Post Link */}
                            <button
                                type="button"
                                onClick={() => setShowCheckPostModal(true)}
                                style={{
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    backgroundColor: '#fffbeb',
                                    color: '#b45309',
                                    border: '1px solid #fde68a',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    textDecoration: 'underline'
                                }}
                                title="Click to view Check Post by Lorry Number"
                            >
                                🚧 Check Post
                            </button>
                            {/* Bank Loan Link */}
                            <button
                                type="button"
                                onClick={() => setShowBankLoanModal(true)}
                                style={{
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    backgroundColor: '#eff6ff',
                                    color: '#2563eb',
                                    border: '1px solid #bfdbfe',
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    textDecoration: 'underline'
                                }}
                                title="Click to view Bank Loan by Lorry Number"
                            >
                                🏦 Bank Loan
                            </button>
                        </div>
                    </div>
                </div>

                {/* Table */}
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', marginBottom: '20px', border: '1px solid #000' }}>
                    <thead>
                        <tr style={{ backgroundColor: '#f3f4f6', borderBottom: '1px solid #000' }}>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '700' }}>Date</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '700' }}>Bags</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>Variety</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>{pattiMode === 'party' ? 'Party Net WB' : 'Net WB'}</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>Shoot</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>S.Net WB</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>Rate</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>Amount</th>
                            <th style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>Lorry No</th>
                        </tr>
                    </thead>
                    <tbody>
                        {calculatedTrips.map((trip, idx) => (
                            <tr key={idx} style={{ borderBottom: '1px solid #ddd' }}>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center' }}>
                                    {trip.unloadingDate ? new Date(trip.unloadingDate).toLocaleDateString('en-GB') : '-'}
                                </td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'center', fontWeight: '600' }}>{trip.bags ? trip.bags.toLocaleString('en-IN') : '0'}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left' }}>{trip.variety}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left' }}>{trip.netWt ? trip.netWt.toLocaleString('en-IN') : '0'}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', color: '#dc2626', fontWeight: '600' }}>{trip.shoot ? trip.shoot.toLocaleString('en-IN') : '0'}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '600' }}>{trip.suteNetWt ? trip.suteNetWt.toLocaleString('en-IN') : '0'}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', color: '#16a34a', fontWeight: '700' }}>{trip.rate ? trip.rate.toLocaleString('en-IN') : '0'}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '600' }}>{trip.amount.toLocaleString('en-IN')}</td>
                                <td style={{ border: '1px solid #000', padding: '6px', textAlign: 'left', fontWeight: '700' }}>{trip.lorryNo}</td>
                            </tr>
                        ))}
                        {/* Totals Row */}
                        <tr style={{ backgroundColor: '#f9fafb', borderTop: '2px solid #000', borderBottom: '2px solid #000', fontWeight: '800' }}>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'center' }}>Total</td>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'center' }}>{totalBags.toLocaleString('en-IN')}</td>
                            <td style={{ border: '1px solid #000', padding: '8px' }}></td>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'left' }}>{totalNetWt.toLocaleString('en-IN')}</td>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'left', color: '#dc2626' }}>{totalShoot.toLocaleString('en-IN')}</td>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'left' }}>{totalSuteNetWt.toLocaleString('en-IN')}</td>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'left' }}></td>
                            <td style={{ border: '1px solid #000', padding: '8px', textAlign: 'left' }}>{totalLorryAmount.toLocaleString('en-IN')}</td>
                            <td style={{ border: '1px solid #000', padding: '8px' }}></td>
                        </tr>
                    </tbody>
                </table>

                {/* Bottom Calculations Layout: Left Stats + Right Breakdown */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: '16px', gap: '20px', flexWrap: 'wrap' }}>
                    {/* Left Side: Avg Stats */}
                    <div style={{ flex: 1, minWidth: '220px', padding: '12px 16px', background: '#fff5f5', borderRadius: '8px', border: '1px solid #fed7d7' }}>
                        <div style={{ fontSize: '15px', fontWeight: '800', color: '#dc2626', marginBottom: '2px' }}>
                            Avg WB : {avgWbPerBag}
                        </div>
                        <div style={{ fontSize: '13px', fontWeight: '700', color: '#dc2626', marginBottom: '14px' }}>
                            Per Bag
                        </div>
                        <div style={{ fontSize: '15px', fontWeight: '800', color: '#dc2626', lineHeight: '1.4' }}>
                            Avg Rate : {avgRate.toLocaleString('en-IN')}
                            <div style={{ fontSize: '13px', fontWeight: '700', color: '#dc2626', marginTop: '2px' }}>
                                {pkgKg} Kg Bag
                            </div>
                        </div>
                    </div>

                    {/* Right Side: Calculation Breakdown */}
                    <div style={{ width: '100%', maxWidth: '440px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '2px solid #000', marginBottom: '6px', fontSize: '14px' }}>
                            <span style={{ fontWeight: '800', color: '#0f172a' }}>Lorry Total Amount:</span>
                            <span style={{ fontWeight: '800', color: '#0f172a' }}>Rs {totalLorryAmount.toLocaleString('en-IN')}</span>
                        </div>

                        {/* Hamali */}
                        <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                            <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Add: Hamali @</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '110px' }}>
                                <input
                                    type="number"
                                    readOnly
                                    value={hamaliRate}
                                    style={{ width: '55px', padding: '3px', textAlign: 'center', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '3px', background: '#f1f5f9', color: '#334155', fontWeight: '700', cursor: 'not-allowed' }}
                                />
                                <span style={{ fontSize: '12px', color: '#475569', fontWeight: '600' }}>
                                    {hamaliUnit === 'per_qtl' ? '/ qtl' : '/ bag'}
                                </span>
                            </div>
                            <span style={{ flex: 1, textAlign: 'right', fontWeight: '600' }}>Rs {hamaliAmount.toLocaleString('en-IN')}</span>
                        </div>

                        {/* Brokerage */}
                        <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                            <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Add: Brokerage @</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '110px' }}>
                                <input
                                    type="number"
                                    readOnly
                                    value={brokerageRate}
                                    style={{ width: '55px', padding: '3px', textAlign: 'center', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '3px', background: '#f1f5f9', color: '#334155', fontWeight: '700', cursor: 'not-allowed' }}
                                />
                                <span style={{ fontSize: '12px', color: '#475569', fontWeight: '600' }}>
                                    {brokerageUnit === 'per_bag' ? '/ bag' : '/ qtl'}
                                </span>
                            </div>
                            <span style={{ flex: 1, textAlign: 'right', fontWeight: '600' }}>Rs {brokerageAmount.toLocaleString('en-IN')}</span>
                        </div>

                        {/* LF */}
                        <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                            <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Add: LF @</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '110px' }}>
                                <input
                                    type="number"
                                    readOnly
                                    value={lfRate}
                                    style={{ width: '55px', padding: '3px', textAlign: 'center', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '3px', background: '#f1f5f9', color: '#334155', fontWeight: '700', cursor: 'not-allowed' }}
                                />
                                <span style={{ fontSize: '12px', color: '#475569', fontWeight: '600' }}>
                                    {lfUnit === 'per_qtl' ? '/ qtl' : '/ bag'}
                                </span>
                            </div>
                            <span style={{ flex: 1, textAlign: 'right', fontWeight: '600' }}>Rs {lfAmount.toLocaleString('en-IN')}</span>
                        </div>

                        {/* Market Fees (All Lorries) */}
                        {(totalMarketFeesAmount > 0 || pattiTrips.some((t: any) => t.linkedPattiRate?.marketPrice || entry.offering?.marketPrice)) && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Add: Market Fees:</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '110px' }}>
                                    <span
                                        onClick={() => setShowMarketFeesModal(true)}
                                        style={{ fontSize: '11px', color: '#0284c7', fontWeight: '700', cursor: 'pointer', textDecoration: 'underline', backgroundColor: '#e0f2fe', padding: '2px 6px', borderRadius: '4px', border: '1px solid #bae6fd' }}
                                        title="Click to view Market Fees by Lorry"
                                    >
                                        All Lorries 🏷️
                                    </span>
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600' }}>Rs {totalMarketFeesAmount.toLocaleString('en-IN')}</span>
                            </div>
                        )}

                        {/* Check Post (All Lorries) */}
                        {(totalCheckPostAmount > 0 || pattiTrips.some((t: any) => t.linkedPattiRate?.checkPost || entry.offering?.checkPost)) && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Add: Check Post:</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '110px' }}>
                                    <span
                                        onClick={() => setShowCheckPostModal(true)}
                                        style={{ fontSize: '11px', color: '#b45309', fontWeight: '700', cursor: 'pointer', textDecoration: 'underline', backgroundColor: '#fef3c7', padding: '2px 6px', borderRadius: '4px', border: '1px solid #fde68a' }}
                                        title="Click to view Check Post by Lorry"
                                    >
                                        All Lorries 🚧
                                    </span>
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600' }}>Rs {totalCheckPostAmount.toLocaleString('en-IN')}</span>
                            </div>
                        )}

                        {/* EGB */}
                        {showEgb && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Add: EGB @</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '110px' }}>
                                    <input
                                        type="number"
                                        step="0.01"
                                        disabled={isReadOnly}
                                        value={egbRate === 0 && !isReadOnly ? '' : egbRate}
                                        onChange={(e) => setEgbRate(e.target.value === '' ? 0 : Number(e.target.value))}
                                        placeholder="0"
                                        style={{ width: '55px', padding: '3px', textAlign: 'center', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '3px', background: isReadOnly ? '#f1f5f9' : '#fff', color: '#334155', fontWeight: '700' }}
                                    />
                                    <span style={{ fontSize: '12px', color: '#475569', fontWeight: '600' }}>
                                        / bag
                                    </span>
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600' }}>Rs {egbAmount.toLocaleString('en-IN')}</span>
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowEgb(false);
                                        }}
                                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px', marginLeft: '6px' }}
                                        title="Remove EGB"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Dynamic Custom Additions */}
                        {customAdditions.map((item: any) => (
                            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '40px', fontWeight: '600', fontSize: '13px', color: '#16a34a' }}>Add:</span>
                                {isReadOnly ? (
                                    <span style={{ flex: 1, fontSize: '12px', color: '#15803d', fontWeight: '600', wordBreak: 'break-word', whiteSpace: 'normal' }}>
                                        {item.label || 'Addition'}
                                    </span>
                                ) : (
                                    <textarea
                                        rows={1}
                                        placeholder="Addition Description (Alphanumeric)"
                                        value={item.label}
                                        onChange={(e) => handleUpdateAdditionRow(item.id, 'label', e.target.value)}
                                        style={{ flex: 1, padding: '4px 6px', fontSize: '12px', border: '1.5px solid #16a34a', borderRadius: '4px', boxSizing: 'border-box', resize: 'vertical', minHeight: '28px', fontFamily: 'inherit' }}
                                    />
                                )}
                                {isReadOnly ? (
                                    <span style={{ fontWeight: '700', fontSize: '12px', color: '#15803d' }}>
                                        Rs {Number(item.amount || 0).toLocaleString('en-IN')}
                                    </span>
                                ) : (
                                    <input
                                        type="number"
                                        placeholder="Amount"
                                        value={item.amount}
                                        onChange={(e) => handleUpdateAdditionRow(item.id, 'amount', e.target.value)}
                                        style={{ width: '90px', padding: '4px 6px', fontSize: '12px', border: '1.5px solid #16a34a', borderRadius: '4px', textAlign: 'right', boxSizing: 'border-box', height: '28px', fontWeight: '700' }}
                                    />
                                )}
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveAdditionRow(item.id)}
                                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                                        title="Remove row"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        ))}

                        {/* Button to add dynamic addition row & restore EGB */}
                        {!isReadOnly && (
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', padding: '3px 0' }}>
                                {!showEgb && (
                                    <button
                                        type="button"
                                        onClick={() => setShowEgb(true)}
                                        style={{ background: 'none', border: 'none', color: '#16a34a', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        + Add EGB
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={handleAddAdditionRow}
                                    style={{ background: 'none', border: 'none', color: '#16a34a', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                    + Add Addition Row
                                </button>
                            </div>
                        )}

                        {/* Sub Total (Additions) */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #cbd5e1', marginBottom: '6px', color: '#16a34a', fontWeight: '800', fontSize: '13px' }}>
                            <span>Total Additions:</span>
                            <span>Rs {totalAdditions.toLocaleString('en-IN')}</span>
                        </div>

                        {/* Total with Additions (Upper line & Bottom line separator before Less deductions) */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderTop: '2px solid #000', borderBottom: '2px solid #000', marginBottom: '8px', color: '#0f172a', fontWeight: '800', fontSize: '13.5px', backgroundColor: '#f8fafc' }}>
                            <span>Total (with Additions):</span>
                            <span>Rs {(totalLorryAmount + totalAdditions).toLocaleString('en-IN')}</span>
                        </div>

                        {/* Less: CD (Cash Discount) */}
                        {showCd && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Less: CD:</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px' }}>
                                    <input
                                        type="number"
                                        readOnly
                                        value={cdRate}
                                        style={{ width: '55px', padding: '3px', textAlign: 'center', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '3px', background: '#f1f5f9', color: '#334155', fontWeight: '700', cursor: 'not-allowed' }}
                                    />
                                    <span style={{ fontSize: '12px', color: '#1e293b', fontWeight: '600', whiteSpace: 'nowrap' }}>
                                        % on Rs {(totalLorryAmount + totalAdditions).toLocaleString('en-IN')}
                                    </span>
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600', color: '#dc2626' }}>- Rs {cdAmount.toLocaleString('en-IN')}</span>
                            </div>
                        )}

                        {/* Less DF */}
                        {showLessDf && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Less: DF:</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px' }}>
                                    <input
                                        type="number"
                                        step="0.01"
                                        disabled={isReadOnly}
                                        value={dfRate === 0 && !isReadOnly ? '' : dfRate}
                                        onChange={(e) => setDfRate(e.target.value === '' ? 0 : Number(e.target.value))}
                                        style={{ width: '60px', padding: '2px 4px', textAlign: 'center', fontSize: '12px', border: '1px solid #ccc', borderRadius: '3px', fontWeight: '600' }}
                                    />
                                    <span style={{ fontSize: '12px', color: '#1e293b', fontWeight: '600', whiteSpace: 'nowrap' }}>
                                        {totalBags}bags x {Number(dfRate || 0).toFixed(2)}
                                    </span>
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600', color: '#dc2626' }}>- Rs {dfAmount.toLocaleString('en-IN')}</span>
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowLessDf(false);
                                        }}
                                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px', marginLeft: '6px' }}
                                        title="Remove Less DF"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Less WB */}
                        {showLessWb && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Less: WB:</span>
                                <div style={{ width: '110px' }}>
                                    <input
                                        type="number"
                                        disabled={isReadOnly}
                                        value={lessWb}
                                        onChange={(e) => setLessWb(Number(e.target.value))}
                                        style={{ width: '80px', padding: '2px', textAlign: 'right', fontSize: '12px', border: '1px solid #ccc', borderRadius: '3px' }}
                                    />
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600', color: '#dc2626' }}>- Rs {Number(lessWb).toLocaleString('en-IN')}</span>
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setLessWb(0);
                                            setShowLessWb(false);
                                        }}
                                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px', marginLeft: '6px' }}
                                        title="Remove Less WB"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Less LF Advance (BRK) */}
                        {showLfAdvanceBrk && (
                            <div style={{ display: 'flex', alignItems: 'center', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '135px', whiteSpace: 'nowrap', fontWeight: '500' }}>Less: LF Adv (BRK):</span>
                                <div style={{ width: '110px' }}>
                                    <input
                                        type="number"
                                        disabled={isReadOnly}
                                        value={lfAdvanceBrk === 0 && !isReadOnly ? '' : lfAdvanceBrk}
                                        onChange={(e) => setLfAdvanceBrk(e.target.value === '' ? 0 : Number(e.target.value))}
                                        placeholder="0"
                                        style={{ width: '80px', padding: '2px', textAlign: 'right', fontSize: '12px', border: '1px solid #ccc', borderRadius: '3px' }}
                                    />
                                </div>
                                <span style={{ flex: 1, textAlign: 'right', fontWeight: '600', color: '#dc2626' }}>- Rs {Number(lfAdvanceBrk || 0).toLocaleString('en-IN')}</span>
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setLfAdvanceBrk(0);
                                            setShowLfAdvanceBrk(false);
                                        }}
                                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px', marginLeft: '6px' }}
                                        title="Remove LF Advance"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Dynamic Custom Deductions */}
                        {customDeductions.map((item: any) => (
                            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 0', borderBottom: '1px solid #eee' }}>
                                <span style={{ width: '40px', fontWeight: '600', fontSize: '13px', color: '#dc2626' }}>Less:</span>
                                {isReadOnly ? (
                                    <span style={{ flex: 1, fontSize: '12px', color: '#b91c1c', fontWeight: '600', wordBreak: 'break-word', whiteSpace: 'normal' }}>
                                        {item.label || 'Deduction'}
                                    </span>
                                ) : (
                                    <textarea
                                        rows={1}
                                        placeholder="Deduction Description (Alphanumeric)"
                                        value={item.label}
                                        onChange={(e) => handleUpdateDeductionRow(item.id, 'label', e.target.value)}
                                        style={{ flex: 1, padding: '4px 6px', fontSize: '12px', border: '1.5px solid #dc2626', borderRadius: '4px', boxSizing: 'border-box', resize: 'vertical', minHeight: '28px', fontFamily: 'inherit' }}
                                    />
                                )}
                                {isReadOnly ? (
                                    <span style={{ fontWeight: '700', fontSize: '12px', color: '#b91c1c' }}>
                                        - Rs {Number(item.amount || 0).toLocaleString('en-IN')}
                                    </span>
                                ) : (
                                    <input
                                        type="number"
                                        placeholder="Amount"
                                        value={item.amount}
                                        onChange={(e) => handleUpdateDeductionRow(item.id, 'amount', e.target.value)}
                                        style={{ width: '90px', padding: '4px 6px', fontSize: '12px', border: '1.5px solid #dc2626', borderRadius: '4px', textAlign: 'right', boxSizing: 'border-box', height: '28px', fontWeight: '700' }}
                                    />
                                )}
                                {!isReadOnly && (
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveDeductionRow(item.id)}
                                        style={{ background: 'none', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', padding: '0 4px', fontSize: '14px' }}
                                        title="Remove row"
                                    >
                                        ✕
                                    </button>
                                )}
                            </div>
                        ))}

                        {/* Button to add dynamic deduction row and restore Less CD / Less DF / Less WB / Less LF Advance */}
                        {!isReadOnly && (
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', padding: '3px 0' }}>
                                {!showCd && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowCd(true);
                                            if (!cdRate || cdRate === 0) {
                                                const offerCd = Number(entry.offering?.finalCdValue2 ?? entry.offering?.finalCdValue ?? entry.offering?.cdValue2 ?? entry.offering?.cdValue ?? 0);
                                                setCdRate(offerCd > 0 ? offerCd : 1);
                                            }
                                        }}
                                        style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        + Add CD
                                    </button>
                                )}
                                {!showLessDf && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowLessDf(true);
                                            if (!dfRate || dfRate === 0) setDfRate(0.3);
                                        }}
                                        style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        + Add Less DF
                                    </button>
                                )}
                                {!showLessWb && (
                                    <button
                                        type="button"
                                        onClick={() => setShowLessWb(true)}
                                        style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        + Add Less WB
                                    </button>
                                )}
                                {!showLfAdvanceBrk && (
                                    <button
                                        type="button"
                                        onClick={() => setShowLfAdvanceBrk(true)}
                                        style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    >
                                        + Add LF Adv (BRK)
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={handleAddDeductionRow}
                                    style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: '700', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                    - Add Deduction Row
                                </button>
                            </div>
                        )}

                        {/* Grand Total */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '2px solid #000', borderBottom: '2px double #000', marginTop: '8px', fontSize: '15px', fontWeight: '800', color: '#1e3a8a' }}>
                            <span>Grand Total:</span>
                            <span>Rs {grandTotal.toLocaleString('en-IN')}</span>
                        </div>
                    </div>
                </div>

                {/* Footer Buttons */}
                <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px', borderTop: '1px solid #eee', paddingTop: '16px' }}>
                    <button
                        onClick={onClose}
                        style={{
                            padding: '8px 16px',
                            border: '1px solid #ccc',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            fontWeight: '600',
                            backgroundColor: '#f9fafb'
                        }}
                    >
                        Close
                    </button>
                    <button
                        onClick={handlePrint}
                        style={{
                            padding: '8px 16px',
                            backgroundColor: '#3b82f6',
                            color: 'white',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontSize: '13px',
                            fontWeight: '700'
                        }}
                    >
                        🖨️ Print Patti
                    </button>
                    {!isReadOnly && (
                        <button
                            onClick={handleSave}
                            disabled={isSavingPatti}
                            style={{
                                padding: '8px 16px',
                                backgroundColor: isSavingPatti ? '#6ee7b7' : '#10b981',
                                color: 'white',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: isSavingPatti ? 'not-allowed' : 'pointer',
                                fontSize: '13px',
                                fontWeight: '700'
                            }}
                        >
                            {isSavingPatti ? '⏳ Saving Patti...' : `💾 Save & Complete ${pattiMode === 'party' ? 'Party' : 'Mill'} Patti`}
                        </button>
                    )}
                </div>

                {/* Market Fees Modal (Popup showing only Lorry Number & linked Market Fees) */}
                {showMarketFeesModal && (
                    <div style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '100%',
                        backgroundColor: 'rgba(0, 0, 0, 0.55)',
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        zIndex: 1100
                    }}>
                        <div style={{
                            backgroundColor: '#ffffff',
                            borderRadius: '8px',
                            width: '90%',
                            maxWidth: '460px',
                            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
                            overflow: 'hidden',
                            border: '1px solid #e2e8f0'
                        }}>
                            {/* Modal Header */}
                            <div style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '14px 18px',
                                backgroundColor: '#f0fdf4',
                                borderBottom: '1px solid #bbf7d0'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '18px' }}>🏷️</span>
                                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#166534' }}>
                                        Market Fees by Lorry
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowMarketFeesModal(false)}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        fontSize: '18px',
                                        color: '#64748b',
                                        cursor: 'pointer',
                                        fontWeight: 'bold',
                                        padding: '0 4px',
                                        lineHeight: 1
                                    }}
                                >
                                    ✕
                                </button>
                            </div>

                            {/* Modal Content */}
                            <div style={{ padding: '16px 18px', maxHeight: '60vh', overflowY: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                    <thead>
                                        <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                                            <th style={{ padding: '8px 10px', textAlign: 'center', fontWeight: '700', color: '#475569', width: '50px' }}>#</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '700', color: '#475569' }}>Lorry No</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: '#475569' }}>Market Fees</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {pattiTrips.map((trip: any, idx: number) => {
                                            const lpr = trip.linkedPattiRate || {};
                                            const off = entry.offering || {};
                                            const mVal = lpr.marketPriceValue !== undefined && lpr.marketPriceValue !== null && String(lpr.marketPriceValue).trim() !== ''
                                                ? lpr.marketPriceValue
                                                : (off.finalMarketPriceValue2 ?? off.finalMarketPriceValue ?? off.marketPriceValue2 ?? off.marketPriceValue);
                                            const mUnit = lpr.marketPriceUnit || off.finalMarketPriceUnit2 || off.finalMarketPriceUnit || off.marketPriceUnit2 || off.marketPriceUnit || 'percentage';
                                            const mEnabled = lpr.marketPrice === true || lpr.marketPrice === 'true' || off.marketPrice === true || off.marketPrice === 'true';

                                            let formattedFees = '-';
                                            if (mVal !== undefined && mVal !== null && String(mVal).trim() !== '') {
                                                const unitLabel = mUnit === 'percentage' ? '%' : (mUnit === 'per_bag' ? ' / Bag' : (mUnit === 'per_qtl' ? ' / Qtl' : ' Lumps'));
                                                formattedFees = `${mVal}${unitLabel}`;
                                            } else if (mEnabled) {
                                                formattedFees = 'Yes';
                                            }

                                            return (
                                                <tr key={trip.id || idx} style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                                                    <td style={{ padding: '8px 10px', textAlign: 'center', color: '#64748b', fontWeight: '600' }}>{idx + 1}</td>
                                                    <td style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '700', color: '#0f172a' }}>
                                                        {trip.lorryNumber?.toUpperCase() || '-'}
                                                    </td>
                                                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: formattedFees !== '-' ? '#059669' : '#94a3b8' }}>
                                                        {formattedFees}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {pattiTrips.length === 0 && (
                                            <tr>
                                                <td colSpan={3} style={{ padding: '16px', textAlign: 'center', color: '#94a3b8' }}>
                                                    No lorries linked with patti rate
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                    {pattiTrips.length > 0 && (
                                        <tfoot>
                                            <tr style={{ backgroundColor: '#f1f5f9', borderTop: '2px solid #cbd5e1' }}>
                                                <td colSpan={2} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '800', color: '#0f172a' }}>
                                                    Total Market Fees:
                                                </td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '800', color: '#059669', fontSize: '13px' }}>
                                                    Rs {totalMarketFeesAmount.toLocaleString('en-IN')}
                                                </td>
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>
                            </div>

                            {/* Modal Footer */}
                            <div style={{
                                padding: '10px 18px',
                                backgroundColor: '#f8fafc',
                                borderTop: '1px solid #e2e8f0',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center'
                            }}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowMarketFeesModal(false);
                                        setShowCheckPostModal(true);
                                    }}
                                    style={{
                                        padding: '5px 10px',
                                        backgroundColor: '#fffbeb',
                                        color: '#b45309',
                                        border: '1px solid #fde68a',
                                        borderRadius: '4px',
                                        fontSize: '12px',
                                        fontWeight: '700',
                                        cursor: 'pointer'
                                    }}
                                >
                                    🚧 View Check Post
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowMarketFeesModal(false)}
                                    style={{
                                        padding: '6px 14px',
                                        backgroundColor: '#16a34a',
                                        color: '#ffffff',
                                        border: 'none',
                                        borderRadius: '4px',
                                        fontSize: '12px',
                                        fontWeight: '700',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Check Post Modal (Popup showing Lorry Number & linked Check Post details) */}
                {showCheckPostModal && (
                    <div style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '100%',
                        backgroundColor: 'rgba(0, 0, 0, 0.55)',
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        zIndex: 1100
                    }}>
                        <div style={{
                            backgroundColor: '#ffffff',
                            borderRadius: '8px',
                            width: '90%',
                            maxWidth: '460px',
                            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
                            overflow: 'hidden',
                            border: '1px solid #e2e8f0'
                        }}>
                            {/* Modal Header */}
                            <div style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '14px 18px',
                                backgroundColor: '#fffbeb',
                                borderBottom: '1px solid #fde68a'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '18px' }}>🚧</span>
                                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#92400e' }}>
                                        Check Post by Lorry
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowCheckPostModal(false)}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        fontSize: '18px',
                                        color: '#64748b',
                                        cursor: 'pointer',
                                        fontWeight: 'bold',
                                        padding: '0 4px',
                                        lineHeight: 1
                                    }}
                                >
                                    ✕
                                </button>
                            </div>

                            {/* Modal Content */}
                            <div style={{ padding: '16px 18px', maxHeight: '60vh', overflowY: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                    <thead>
                                        <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                                            <th style={{ padding: '8px 10px', textAlign: 'center', fontWeight: '700', color: '#475569', width: '50px' }}>#</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '700', color: '#475569' }}>Lorry No</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: '#475569' }}>Check Post</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {pattiTrips.map((trip: any, idx: number) => {
                                            const lpr = trip.linkedPattiRate || {};
                                            const off = entry.offering || {};
                                            const cpVal = lpr.checkPostValue !== undefined && lpr.checkPostValue !== null && String(lpr.checkPostValue).trim() !== ''
                                                ? lpr.checkPostValue
                                                : (off.finalCheckPostValue2 ?? off.finalCheckPostValue ?? off.checkPostValue2 ?? off.checkPostValue);
                                            const cpUnit = lpr.checkPostUnit || off.finalCheckPostUnit2 || off.finalCheckPostUnit || off.checkPostUnit2 || off.checkPostUnit || 'lumps';
                                            const cpEnabled = lpr.checkPost === true || lpr.checkPost === 'true' || off.checkPost === true || off.checkPost === 'true';

                                            let formattedFees = '-';
                                            if (cpVal !== undefined && cpVal !== null && String(cpVal).trim() !== '') {
                                                const unitLabel = cpUnit === 'percentage' ? '%' : (cpUnit === 'per_bag' ? ' / Bag' : (cpUnit === 'per_qtl' ? ' / Qtl' : ' Lumps'));
                                                formattedFees = `${cpVal}${unitLabel}`;
                                            } else if (cpEnabled) {
                                                formattedFees = 'Yes';
                                            }

                                            return (
                                                <tr key={trip.id || idx} style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                                                    <td style={{ padding: '8px 10px', textAlign: 'center', color: '#64748b', fontWeight: '600' }}>{idx + 1}</td>
                                                    <td style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '700', color: '#0f172a' }}>
                                                        {trip.lorryNumber?.toUpperCase() || '-'}
                                                    </td>
                                                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: formattedFees !== '-' ? '#b45309' : '#94a3b8' }}>
                                                        {formattedFees}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {pattiTrips.length === 0 && (
                                            <tr>
                                                <td colSpan={3} style={{ padding: '16px', textAlign: 'center', color: '#94a3b8' }}>
                                                    No lorries linked with patti rate
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                    {pattiTrips.length > 0 && (
                                        <tfoot>
                                            <tr style={{ backgroundColor: '#fffbeb', borderTop: '2px solid #fde68a' }}>
                                                <td colSpan={2} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '800', color: '#0f172a' }}>
                                                    Total Check Post:
                                                </td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '800', color: '#b45309', fontSize: '13px' }}>
                                                    Rs {totalCheckPostAmount.toLocaleString('en-IN')}
                                                </td>
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>
                            </div>

                            {/* Modal Footer */}
                            <div style={{
                                padding: '10px 18px',
                                backgroundColor: '#f8fafc',
                                borderTop: '1px solid #e2e8f0',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center'
                            }}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowCheckPostModal(false);
                                        setShowMarketFeesModal(true);
                                    }}
                                    style={{
                                        padding: '5px 10px',
                                        backgroundColor: '#ecfdf5',
                                        color: '#059669',
                                        border: '1px solid #a7f3d0',
                                        borderRadius: '4px',
                                        fontSize: '12px',
                                        fontWeight: '700',
                                        cursor: 'pointer'
                                    }}
                                >
                                    🏷️ View Market Fees
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowCheckPostModal(false)}
                                    style={{
                                        padding: '6px 14px',
                                        backgroundColor: '#d97706',
                                        color: '#ffffff',
                                        border: 'none',
                                        borderRadius: '4px',
                                        fontSize: '12px',
                                        fontWeight: '700',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Bank Loan Modal (Popup showing Lorry Number & linked Bank Loan details) */}
                {showBankLoanModal && (
                    <div style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '100%',
                        backgroundColor: 'rgba(0, 0, 0, 0.55)',
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        zIndex: 1100
                    }}>
                        <div style={{
                            backgroundColor: '#ffffff',
                            borderRadius: '8px',
                            width: '90%',
                            maxWidth: '460px',
                            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
                            overflow: 'hidden',
                            border: '1px solid #e2e8f0'
                        }}>
                            {/* Modal Header */}
                            <div style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '14px 18px',
                                backgroundColor: '#eff6ff',
                                borderBottom: '1px solid #bfdbfe'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '18px' }}>🏦</span>
                                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: '800', color: '#1e40af' }}>
                                        Bank Loan by Lorry
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowBankLoanModal(false)}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        fontSize: '18px',
                                        color: '#64748b',
                                        cursor: 'pointer',
                                        fontWeight: 'bold',
                                        padding: '0 4px',
                                        lineHeight: 1
                                    }}
                                >
                                    ✕
                                </button>
                            </div>

                            {/* Modal Content */}
                            <div style={{ padding: '16px 18px', maxHeight: '60vh', overflowY: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                    <thead>
                                        <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                                            <th style={{ padding: '8px 10px', textAlign: 'center', fontWeight: '700', color: '#475569', width: '50px' }}>#</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '700', color: '#475569' }}>Lorry No</th>
                                            <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: '#475569' }}>Bank Loan</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {pattiTrips.map((trip: any, idx: number) => {
                                            const lpr = trip.linkedPattiRate || {};
                                            const off = entry.offering || {};
                                            const bVal = lpr.bankLoanValue !== undefined && lpr.bankLoanValue !== null && String(lpr.bankLoanValue).trim() !== ''
                                                ? lpr.bankLoanValue
                                                : (off.finalBankLoanValue2 ?? off.finalBankLoanValue ?? off.bankLoanValue2 ?? off.bankLoanValue);
                                            const bUnit = lpr.bankLoanUnit || off.finalBankLoanUnit2 || off.finalBankLoanUnit || off.bankLoanUnit2 || off.bankLoanUnit || 'lumps';
                                            const bEnabled = lpr.bankLoan === true || lpr.bankLoan === 'true' || off.bankLoanEnabled === true || off.bankLoanEnabled === 'true';

                                            let formattedLoan = '-';
                                            if (bVal !== undefined && bVal !== null && String(bVal).trim() !== '') {
                                                const unitLabel = bUnit === 'per_bag' ? ' / Bag' : (bUnit === 'per_qtl' ? ' / Qtl' : (bUnit === 'percentage' ? '%' : ' Lumps'));
                                                formattedLoan = `${bVal}${unitLabel}`;
                                            } else if (bEnabled) {
                                                formattedLoan = 'Yes';
                                            }

                                            return (
                                                <tr key={trip.id || idx} style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f8fafc' }}>
                                                    <td style={{ padding: '8px 10px', textAlign: 'center', color: '#64748b', fontWeight: '600' }}>{idx + 1}</td>
                                                    <td style={{ padding: '8px 10px', textAlign: 'left', fontWeight: '700', color: '#0f172a' }}>
                                                        {trip.lorryNumber?.toUpperCase() || '-'}
                                                    </td>
                                                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '700', color: formattedLoan !== '-' ? '#2563eb' : '#94a3b8' }}>
                                                        {formattedLoan}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {pattiTrips.length === 0 && (
                                            <tr>
                                                <td colSpan={3} style={{ padding: '16px', textAlign: 'center', color: '#94a3b8' }}>
                                                    No lorries linked with patti rate
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Modal Footer */}
                            <div style={{
                                padding: '10px 18px',
                                backgroundColor: '#f8fafc',
                                borderTop: '1px solid #e2e8f0',
                                textAlign: 'right'
                            }}>
                                <button
                                    type="button"
                                    onClick={() => setShowBankLoanModal(false)}
                                    style={{
                                        padding: '6px 14px',
                                        backgroundColor: '#2563eb',
                                        color: '#ffffff',
                                        border: 'none',
                                        borderRadius: '4px',
                                        fontSize: '12px',
                                        fontWeight: '700',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default CompletedLots;
