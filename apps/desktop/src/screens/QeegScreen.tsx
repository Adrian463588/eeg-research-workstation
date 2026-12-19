import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FolderSync,
  Layers,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { ActionButton } from '../components/UiControls';
import { AnchoredSpotlightPopover } from '../components/OnboardingPrimitives';
import { QeegMontageDialog } from '../components/qeeg/QeegMontageDialog';
import { QeegTopomapSkeleton, QeegTopomapStage } from '../components/qeeg/QeegTopomapStage';
import {
  QeegChannelSelector,
  computeSpatialMode,
  getAnatomicalRegion,
} from '../components/qeeg/QeegChannelSelector';
import {
  ACTION_CLS,
  CONTROL_CLS,
  DEFAULT_BANDS,
  EEG32_PRESET,
  FOUR_BAND_PRESET,
  LIMITED_GAMMA_PRESET,
  PERSISTED_MONTAGE_PREFIX,
  PRIMARY_CLS,
  SAVED_QEEG_RUN_KEY,
  SURFACE_CLS,
  errorText,
  recordLabel,
  type Catalog,
  type ChannelItem,
  type ColorScaleMode,
  type Inspection,
  type InterpolationMode,
  type PersistedMontageConfig,
  type PowerMetric,
  type Preview,
  type QeegSeed,
  type Result,
  type Selection,
  type Source,
  type SpatialMode,
} from '../components/qeeg/qeegTypes';
import { exportBatchQeeg, invokeBackend, isTauriRuntime, trackJobProgress } from '../lib/ipc';
import type { ActiveJobSummary } from '../lib/workspaceCache';
import type { AssistantContextSeed, SpotlightStepSpec } from '../types/eeg';
import { InteractiveQeeg } from './InteractiveQeeg';
import { BatchResultsExplorer } from '../components/qeeg/BatchResultsExplorer';
import { ExportModal } from '../components/qeeg/ExportModal';

export type { QeegSeed };

function command<T>(request: Record<string, unknown>) {
  return invokeBackend<T>('qeeg_command', { request });
}

const WORKSPACE_QEEG_PREFS_KEY = 'eeg:qeeg-workspace-prefs';

function loadWorkspaceMontageDefaults(): PersistedMontageConfig | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_QEEG_PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedMontageConfig>;
    return {
      standard: typeof parsed.standard === 'string' ? parsed.standard : '',
      reviewer: typeof parsed.reviewer === 'string' ? parsed.reviewer : '',
      aliases: typeof parsed.aliases === 'string' ? parsed.aliases : '',
      useProposals: parsed.useProposals === true,
      allowSubset: parsed.allowSubset === true,
    };
  } catch {
    return null;
  }
}

function loadSavedMontage(recordingId: string): PersistedMontageConfig | null {
  if (!recordingId) return loadWorkspaceMontageDefaults();
  try {
    const raw = localStorage.getItem(PERSISTED_MONTAGE_PREFIX + recordingId);
    if (!raw) return loadWorkspaceMontageDefaults();
    const parsed = JSON.parse(raw) as Partial<PersistedMontageConfig>;
    return {
      standard: typeof parsed.standard === 'string' ? parsed.standard : '',
      reviewer: typeof parsed.reviewer === 'string' ? parsed.reviewer : '',
      aliases: typeof parsed.aliases === 'string' ? parsed.aliases : '',
      useProposals: parsed.useProposals === true,
      allowSubset: parsed.allowSubset === true,
    };
  } catch {
    return loadWorkspaceMontageDefaults();
  }
}

function saveMontageConfig(recordingId: string, config: PersistedMontageConfig) {
  try {
    if (config.standard) {
      localStorage.setItem(WORKSPACE_QEEG_PREFS_KEY, JSON.stringify(config));
    }
    if (!recordingId) return;
    if (!config.standard) {
      localStorage.removeItem(PERSISTED_MONTAGE_PREFIX + recordingId);
      return;
    }
    localStorage.setItem(PERSISTED_MONTAGE_PREFIX + recordingId, JSON.stringify(config));
  } catch {
    // Ignore storage quota failures
  }
}

function buildMontagePayload(cfg: PersistedMontageConfig): Record<string, unknown> {
  if (!cfg.standard) return {};
  if (!cfg.reviewer.trim()) {
    throw new Error('Enter the researcher who reviewed this montage.');
  }
  const mapping: Record<string, string> = Object.create(null);
  for (const line of cfg.aliases.split('\n').map((s) => s.trim()).filter(Boolean)) {
    const [original, mapped, extra] = line.split('=').map((word) => word.trim());
    if (!original || !mapped || extra !== undefined || Object.hasOwn(mapping, original)) {
      throw new Error('Enter one unique recording label and electrode name per line, separated by =.');
    }
    mapping[original] = mapped;
  }
  return {
    standard: cfg.standard,
    reviewer: cfg.reviewer.trim(),
    aliases: mapping,
    use_proposals: cfg.useProposals,
    allow_subset: cfg.allowSubset,
  };
}

export function QeegScreen({
  recordingId,
  seed,
  reportJobState,
  onInterpretResults,
}: {
  recordingId?: string;
  seed?: QeegSeed;
  reportJobState?: (slotKey: string, summary: ActiveJobSummary | null) => void;
  onInterpretResults?: (ctxSeed: AssistantContextSeed) => void;
}) {
  const [source, setSource] = useState<Source>();
  const [changingSource, setChangingSource] = useState(false);
  const [catalog, setCatalog] = useState<Catalog>();
  const [record, setRecord] = useState('');
  const [condition, setCondition] = useState('');
  const [selections, setSelections] = useState<Selection[]>([]);
  const [pair, setPair] = useState(false);
  const [pairReviewer, setPairReviewer] = useState('');
  const [standard, setStandard] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [aliases, setAliases] = useState('');
  const [useProposals, setUseProposals] = useState(false);
  const [allowSubset, setAllowSubset] = useState(false);
  const [montageModalOpen, setMontageModalOpen] = useState(false);
  const [montageModalError, setMontageModalError] = useState('');
  const [metric, setMetric] = useState<PowerMetric>('absolute_uv2');
  const [colorScale, setColorScale] = useState<ColorScaleMode>('independent');
  const [interpolation, setInterpolation] = useState<InterpolationMode>('linear');
  const [showMarkers, setShowMarkers] = useState(true);
  const [viewMarkers, setViewMarkers] = useState(true);
  const [viewLabels, setViewLabels] = useState(false);
  const [showValues, setShowValues] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [windowS, setWindowS] = useState(2);
  const [overlap, setOverlap] = useState(50);
  const [fft, setFft] = useState(1);
  const [reference, setReference] = useState([1, 45]);
  const [preset, setPreset] = useState<'research' | 'limited_gamma' | 'four_band' | 'eeg32'>('research');
  const [bands, setBands] = useState<Record<string, number[]>>(DEFAULT_BANDS);
  const [labels, setLabels] = useState(false);
  const [contours, setContours] = useState(0);
  const [timeStart, setTimeStart] = useState('');
  const [timeEnd, setTimeEnd] = useState('');
  const [inspection, setInspection] = useState<Inspection>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [jobId, setJobId] = useState('');
  const [runId, setRunId] = useState(() => localStorage.getItem(SAVED_QEEG_RUN_KEY) ?? '');
  const [progress, setProgress] = useState<number | null>(null);
  const [stage, setStage] = useState('');
  const [result, setResult] = useState<Result>();
  const [preview, setPreview] = useState<Preview>();
  const [lastRunSig, setLastRunSig] = useState('');
  const [batchAll, setBatchAll] = useState(true);
  const [activeItem, setActiveItem] = useState<number | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalScope, setExportModalScope] = useState<'all' | 'selected'>('all');
  const [batchSelectedItems, setBatchSelectedItems] = useState<number[]>([]);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [channelSelectorOpen, setChannelSelectorOpen] = useState(false);
  const [techDrawerOpen, setTechDrawerOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(
    () => localStorage.getItem('eeg:qeeg-onboarding-dismissed') === 'true',
  );
  const [onboardingStepIndex, setOnboardingStepIndex] = useState<number>(0);

  const onboardingSteps: SpotlightStepSpec[] = useMemo(
    () => [
      {
        id: 'step-qeeg-channels',
        guideGroup: 'qeeg-guide',
        stepNumber: 1,
        totalSteps: 3,
        targetId: 'qeeg-channels',
        title: 'Selective Channel Analysis',
        description:
          'Choose which scalp electrodes to include in spectral power estimation. Filter by anatomical region or select individual channels.',
        route: 'qeeg',
      },
      {
        id: 'step-qeeg-montage',
        guideGroup: 'qeeg-guide',
        stepNumber: 2,
        totalSteps: 3,
        targetId: 'qeeg-montage',
        title: 'Review Montage Geometry',
        description:
          'Confirm standard 10–20 electrode mapping and designate a reviewing researcher for publication provenance.',
        route: 'qeeg',
      },
      {
        id: 'step-qeeg-generate',
        guideGroup: 'qeeg-guide',
        stepNumber: 3,
        totalSteps: 3,
        targetId: 'qeeg-generate',
        title: 'Generate Topographic Brain Maps',
        description:
          'Compute Welch spectral power and render synchronized topomaps (Delta, Theta, Alpha, Beta, Gamma) across all selected electrodes.',
        route: 'qeeg',
      },
    ],
    [],
  );

  const activeOnboardingStep = useMemo(() => {
    if (onboardingDismissed || !source) return null;
    return onboardingSteps[onboardingStepIndex] ?? null;
  }, [onboardingDismissed, source, onboardingSteps, onboardingStepIndex]);

  const handleDismissOnboardingStep = (_stepId: string) => {
    if (onboardingStepIndex < onboardingSteps.length - 1) {
      setOnboardingStepIndex((i) => i + 1);
    } else {
      setOnboardingDismissed(true);
      localStorage.setItem('eeg:qeeg-onboarding-dismissed', 'true');
    }
  };

  const handleDismissOnboardingAll = () => {
    setOnboardingDismissed(true);
    localStorage.setItem('eeg:qeeg-onboarding-dismissed', 'true');
  };

  const channelItems = useMemo<ChannelItem[]>(() => {
    if (!inspection?.channel_details) {
      if (preview?.electrodes) {
        return preview.electrodes.map((el) => {
          const site = el.site ?? el.channel;
          return {
            channel: el.channel,
            site: el.site ?? null,
            reference: el.reference ?? null,
            region: getAnatomicalRegion(site),
            qc: 'GOOD',
            eligible: true,
            included: selectedChannels.length ? selectedChannels.includes(el.channel) : true,
          };
        });
      }
      return [];
    }
    const selectedSet = new Set(selectedChannels);
    return inspection.channel_details.map((detail) => {
      const site = detail.site ?? detail.channel;
      const region = getAnatomicalRegion(site);
      const eligible = detail.eligible !== false;
      return {
        channel: detail.channel,
        site: detail.site ?? null,
        reference: detail.reference ?? null,
        region,
        qc: (detail.qc as any) || 'GOOD',
        eligible,
        included: selectedChannels.length ? selectedSet.has(detail.channel) : eligible,
      };
    });
  }, [inspection?.channel_details, preview?.electrodes, selectedChannels]);

  const current = catalog?.records.find((r) => r.recording_id === record);
  const customTimeRange = useMemo<[number, number] | undefined>(() => {
    if (!timeStart.trim() && !timeEnd.trim()) return undefined;
    const s = Number(timeStart || 0);
    const e = Number(timeEnd || inspection?.duration_s || 0);
    if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s) return undefined;
    return [s, e];
  }, [timeStart, timeEnd, inspection?.duration_s]);

  const selected: Selection | undefined = current
    ? {
        recording_id: current.recording_id,
        ...((condition && current.review_id) || customTimeRange
          ? {
              selection: {
                ...(condition && current.review_id
                  ? { condition, review_id: current.review_id }
                  : { condition: condition || '', review_id: current.review_id ?? 0 }),
                ...(customTimeRange ? { time_range_s: customTimeRange } : {}),
              },
            }
          : {}),
      }
    : undefined;

  const desktop = isTauriRuntime();
  const reviewerInputRef = useRef<HTMLInputElement>(null);
  const missingReviewer = Boolean(standard && !reviewer.trim());
  const needsMontageReview =
    preview?.code === 'MONTAGE_REVIEW_REQUIRED' ||
    Boolean(result?.items.some((it) => it.status === 'NUMERIC_ONLY' && /montage/i.test(it.issue ?? '')));

  const currentConfigSig = useMemo(
    () =>
      JSON.stringify({
        record,
        condition,
        selections,
        selectedChannels: [...selectedChannels].sort(),
        pair,
        standard,
        reviewer: reviewer.trim(),
        aliases,
        useProposals,
        allowSubset,
        preset,
        bands,
        colorScale,
        interpolation,
        showMarkers,
        showLog,
        labels,
        contours,
        windowS,
        overlap,
        fft,
        reference,
        timeStart,
        timeEnd,
      }),
    [
      record,
      condition,
      selections,
      selectedChannels,
      pair,
      standard,
      reviewer,
      aliases,
      useProposals,
      allowSubset,
      preset,
      bands,
      colorScale,
      interpolation,
      showMarkers,
      showLog,
      labels,
      contours,
      windowS,
      overlap,
      fft,
      reference,
      timeStart,
      timeEnd,
    ],
  );
  const isStale = Boolean(preview && lastRunSig && lastRunSig !== currentConfigSig);

  useEffect(() => {
    if (!reportJobState) return;
    if (busy || jobId) {
      reportJobState('qeeg', {
        jobId: jobId || 'qeeg-pending',
        route: 'qeeg',
        label: 'QEEG Brain Mapping',
        status: 'RUNNING',
        pct: progress,
      });
    } else {
      reportJobState('qeeg', null);
    }
  }, [busy, jobId, progress, reportJobState]);

  function focusReviewer() {
    reviewerInputRef.current?.focus();
    reviewerInputRef.current?.scrollIntoView?.({ block: 'center' });
  }

  function applyMontageState(cfg: PersistedMontageConfig, persistRecId?: string) {
    setStandard(cfg.standard);
    setReviewer(cfg.reviewer);
    setAliases(cfg.aliases);
    setUseProposals(cfg.useProposals);
    setAllowSubset(cfg.allowSubset);
    setInspection(undefined);
    setInteractive(false);
    setNotice('');
    if (persistRecId) {
      saveMontageConfig(persistRecId, cfg);
    }
  }

  function applyStandard1020Proposals() {
    applyMontageState({
      standard: 'standard_1020',
      reviewer,
      aliases,
      useProposals: true,
      allowSubset: true,
    });
    if (!current && recordingId) {
      load({ source: 'single', single_id: recordingId });
    }
    if (!reviewer.trim()) {
      setTimeout(() => focusReviewer(), 0);
    }
  }

  function settings(
    logOverride?: boolean,
    bandsOverride?: Record<string, number[]>,
    referenceOverride?: [number, number],
  ) {
    const useLog = logOverride ?? showLog;
    return {
      window_s: windowS,
      overlap: overlap / 100,
      fft_multiplier: fft,
      reference_hz: referenceOverride ?? reference,
      bands: bandsOverride ?? bands,
      montage: buildMontagePayload({ standard, reviewer, aliases, useProposals, allowSubset }),
      labels,
      contours,
      color_scale: colorScale,
      interpolation,
      show_markers: showMarkers,
      log_power: useLog,
    };
  }

  async function perform<T>(title: string, work: () => Promise<T>, done: (value: T) => void) {
    setBusy(title);
    setNotice('');
    try {
      done(await work());
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy('');
    }
  }

  async function quietInspect(nextSource: Source, nextRecId: string, montagePayload: Record<string, unknown>) {
    if (!nextRecId) return;
    try {
      const inspected = await command<Inspection>({
        ...nextSource,
        action: 'inspect',
        recording_id: nextRecId,
        montage: montagePayload,
      });
      if (inspected && Array.isArray(inspected.channel_details) && inspected.montage) {
        setInspection(inspected);
      }
    } catch {
      // Quiet auto-inspect skips mocks or missing files without blocking the screen.
    }
  }

  function load(next: Source, seedChannels?: string[]) {
    void perform(
      'Reading published recording inventory',
      async () => {
        const value = await command<Catalog>({ ...next, action: 'catalog' });
        const firstId = value.records[0]?.recording_id ?? '';
        const saved = loadSavedMontage(firstId);
        let nextInspection: Inspection | undefined;
        let montageCfg = {
          standard: saved?.standard ?? '',
          reviewer: saved?.reviewer ?? '',
          aliases: saved?.aliases ?? '',
          useProposals: saved?.useProposals ?? false,
          allowSubset: saved?.allowSubset ?? false,
        };
        if (firstId) {
          let payload: Record<string, unknown> = {};
          if (montageCfg.standard && montageCfg.reviewer.trim()) {
            try {
              payload = buildMontagePayload(montageCfg);
            } catch {
              payload = {};
              montageCfg = { standard: '', reviewer: '', aliases: '', useProposals: false, allowSubset: false };
            }
          }
          try {
            const probe = await command<Inspection>({
              ...next,
              action: 'inspect',
              recording_id: firstId,
              montage: payload,
            });
            if (probe && Array.isArray(probe.channel_details) && probe.montage) {
              nextInspection = probe;
            }
          } catch {
            nextInspection = undefined;
          }
        }
        return { value, firstId, montageCfg, nextInspection };
      },
      ({ value, firstId, montageCfg, nextInspection }) => {
        setSource(next);
        setChangingSource(false);
        setCatalog(value);
        setSelections([]);
        setPair(false);
        setPairReviewer('');
        setCondition('');
        setTimeStart('');
        setTimeEnd('');
        setInteractive(false);
        setRecord(firstId);
        setStandard(montageCfg.standard);
        setReviewer(montageCfg.reviewer);
        setAliases(montageCfg.aliases);
        setUseProposals(montageCfg.useProposals);
        setAllowSubset(montageCfg.allowSubset);
        setInspection(nextInspection);
        if (seedChannels && seedChannels.length > 0) {
          setSelectedChannels(seedChannels);
        } else if (nextInspection?.channel_details && selectedChannels.length === 0) {
          const eligible = nextInspection.channel_details
            .filter((ch) => ch.eligible !== false)
            .map((ch) => ch.channel);
          setSelectedChannels(eligible);
        }
      },
    );
  }

  useEffect(() => {
    if (!seed) return;
    if (seed.source === 'single') {
      load({ source: 'single', single_id: seed.single_id }, seed.channels);
      if (seed.channels?.length) {
        setSelectedChannels(seed.channels);
      }
      if (seed.time_range_s) {
        setTimeStart(String(seed.time_range_s[0]));
        setTimeEnd(String(seed.time_range_s[1]));
      }
      if (seed.preset) {
        setPreset(seed.preset);
        if (seed.preset === 'eeg32') setBands(EEG32_PRESET);
        else if (seed.preset === 'limited_gamma') setBands(LIMITED_GAMMA_PRESET);
        else if (seed.preset === 'four_band') setBands(FOUR_BAND_PRESET);
        else setBands(DEFAULT_BANDS);
      }
      if (seed.metric) {
        setMetric(seed.metric);
      }
    } else {
      load({ source: seed.source, path: seed.path });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  async function choose(kind: 'batch' | 'workspace') {
    try {
      const paths = await invokeBackend<string[]>('pick_batch_paths', { kind: 'folder' });
      if (paths[0]) load({ source: kind, path: paths[0] });
    } catch (error) {
      setNotice(errorText(error));
    }
  }

  function inspect() {
    let nextMontage: Record<string, unknown>;
    try {
      nextMontage = buildMontagePayload({ standard, reviewer, aliases, useProposals, allowSubset });
    } catch (error) {
      setNotice(errorText(error));
      if (missingReviewer) focusReviewer();
      return;
    }
    void perform(
      'Inspecting channel types and coordinates',
      () =>
        command<Inspection>({
          ...source,
          action: 'inspect',
          recording_id: record,
          montage: nextMontage,
        }),
      (nextInspection) => {
        setInspection(nextInspection);
        if (standard && reviewer.trim() && !nextInspection.montage.issue && record) {
          saveMontageConfig(record, { standard, reviewer: reviewer.trim(), aliases, useProposals, allowSubset });
        }
      },
    );
  }

  async function verifyFromDialog(nextCfg: PersistedMontageConfig, closeOnVerified: boolean): Promise<boolean> {
    if (!source || !record) return false;
    let payload: Record<string, unknown>;
    try {
      payload = buildMontagePayload(nextCfg);
    } catch (err) {
      setMontageModalError(errorText(err));
      return false;
    }
    setMontageModalError('');
    setBusy('Inspecting channel types and coordinates');
    try {
      const nextInspection = await command<Inspection>({
        ...source,
        action: 'inspect',
        recording_id: record,
        montage: payload,
      });
      setInspection(nextInspection);
      applyMontageState(nextCfg, closeOnVerified && !nextInspection.montage.issue ? record : undefined);
      setInspection(nextInspection);
      if (nextInspection.montage.issue) {
        setMontageModalError(nextInspection.montage.issue);
        return false;
      }
      if (closeOnVerified) {
        saveMontageConfig(record, nextCfg);
        setMontageModalOpen(false);
      }
      return true;
    } catch (err) {
      setMontageModalError(errorText(err));
      return false;
    } finally {
      setBusy('');
    }
  }

  const normalizedSelections = useMemo(() => {
    const isBatchSource = source && source.source !== 'single';
    let base: Selection[] = [];
    if (isBatchSource && batchAll && catalog?.records.length) {
      base = catalog.records.map((r) => ({ recording_id: r.recording_id }));
    } else if (selections.length) {
      base = selections;
    } else if (selected) {
      base = [selected];
    }
    return base.map((entry) => {
      const sel: Record<string, unknown> = entry.selection ? { ...entry.selection } : {};
      if (!sel.condition) {
        delete sel.condition;
        delete sel.review_id;
      }
      if (selectedChannels.length > 0) {
        sel.channels = selectedChannels;
      }
      return Object.keys(sel).length ? { recording_id: entry.recording_id, selection: sel } : { recording_id: entry.recording_id };
    });
  }, [batchAll, source, catalog?.records, selections, selected, selectedChannels]);

  const toAnalyze = normalizedSelections;
  const canRun = Boolean(
    source && toAnalyze.length && (!pair || (selections.length === 2 && pairReviewer.trim())),
  );

  function run(
    resume?: string,
    overrides?: {
      logPower?: boolean;
      nextMetric?: PowerMetric;
      bands?: Record<string, number[]>;
      reference?: [number, number];
    },
  ) {
    if ((timeStart.trim() || timeEnd.trim()) && !customTimeRange) {
      setNotice('Enter a valid start and end time (in seconds) within the recording.');
      return;
    }
    const effectiveLog = overrides?.logPower ?? showLog;
    if (overrides?.logPower !== undefined) {
      setShowLog(overrides.logPower);
    }
    if (overrides?.nextMetric) {
      setMetric(overrides.nextMetric);
    }
    let nextSettings: Record<string, unknown> | undefined;
    if (!resume) {
      try {
        nextSettings = settings(effectiveLog, overrides?.bands, overrides?.reference);
      } catch (error) {
        setNotice(errorText(error));
        if (missingReviewer) focusReviewer();
        return;
      }
    }
    if (standard && reviewer.trim() && record) {
      saveMontageConfig(record, { standard, reviewer: reviewer.trim(), aliases, useProposals, allowSubset });
    }
    setPreview(undefined);
    setResult(undefined);
    setProgress(null);
    setStage('Starting background worker');
    const submittedSig = currentConfigSig;
    void perform(
      'Analyzing cleaned EEG',
      async () => {
        const request = resume
          ? {}
          : {
              ...source,
              selections: toAnalyze,
              pair_reviewer: pair ? pairReviewer.trim() : null,
              settings: nextSettings,
            };
        const job = await invokeBackend<{ job_id: string; run_id: string }>('start_qeeg_job', {
          request,
          resume,
        });
        setJobId(job.job_id);
        setRunId(job.run_id);
        localStorage.setItem(SAVED_QEEG_RUN_KEY, job.run_id);
        try {
          const tracked = trackJobProgress(job.job_id, (pct, text) => {
            setProgress(pct);
            setStage(text);
          });
          const finalResult = (await tracked.promise).result as Result;
          let autoPreview: Preview | undefined;
          let previewIndex: number | null = null;
          const firstMapped = finalResult.items.find((i) => i.status === 'MAPPED') ?? finalResult.items[0];
          if (firstMapped && firstMapped.status !== 'FAILED') {
            try {
              autoPreview = await command<Preview>({
                action: 'preview',
                run_id: job.run_id,
                item: firstMapped.item,
              });
              previewIndex = firstMapped.item;
            } catch {
              autoPreview = undefined;
            }
          }
          return { finalResult, autoPreview, previewIndex };
        } finally {
          setJobId('');
        }
      },
      ({ finalResult, autoPreview, previewIndex }) => {
        setResult(finalResult);
        setLastRunSig(submittedSig);
        setViewMarkers(showMarkers);
        setViewLabels(labels);
        setActiveItem(previewIndex);
        if (autoPreview) setPreview(autoPreview);
      },
    );
  }

  function reopen() {
    void perform(
      'Checking saved QEEG job',
      async () => {
        const saved = await command<Result | null>({ action: 'state', run_id: runId });
        let autoPreview: Preview | undefined;
        let previewIndex: number | null = null;
        if (saved && saved.items.length > 0) {
          const firstMapped = saved.items.find((i) => i.status === 'MAPPED') ?? saved.items[0];
          if (firstMapped && firstMapped.status !== 'FAILED') {
            try {
              autoPreview = await command<Preview>({
                action: 'preview',
                run_id: runId,
                item: firstMapped.item,
              });
              previewIndex = firstMapped.item;
            } catch {
              autoPreview = undefined;
            }
          }
        }
        return { saved, autoPreview, previewIndex };
      },
      ({ saved, autoPreview, previewIndex }) => {
        if (saved) {
          setResult(saved);
          setActiveItem(previewIndex);
          if (autoPreview) setPreview(autoPreview);
        } else {
          setNotice('This run was interrupted. Resume to verify and reuse completed outputs.');
        }
      },
    );
  }

  function openPreview(item: number) {
    setActiveItem(item);
    setPreview(undefined);
    void perform(
      'Verifying saved figure and channel table',
      () => command<Preview>({ action: 'preview', run_id: runId, item }),
      setPreview,
    );
  }

  const handleToggleSelectItem = (item: number) => {
    setBatchSelectedItems((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item],
    );
  };

  const handleToggleSelectAll = () => {
    if (!result) return;
    const allIndices = result.items.map((i) => i.item);
    setBatchSelectedItems((prev) => (prev.length === allIndices.length ? [] : allIndices));
  };

  const handleBatchExport = async (options: {
    formats: string[];
    asZip: boolean;
    exportDir?: string;
    scope: 'all' | 'selected';
    studyName: string;
  }) => {
    if (!runId) return;
    setBusy('Exporting batch QEEG deliverables...');
    try {
      const itemsToExport =
        options.scope === 'selected' && batchSelectedItems.length > 0 ? batchSelectedItems : undefined;
      const resp = await exportBatchQeeg({
        run_id: runId,
        export_dir: options.exportDir,
        as_zip: options.asZip,
        formats: options.formats,
        study_name: options.studyName,
        items: itemsToExport,
      });
      setExportModalOpen(false);
      setNotice(
        `Export complete: ${resp.exported_items_count} participant recording(s) (${resp.files_count} files) written to ${resp.zip_path || resp.export_dir}`,
      );
    } catch (err) {
      setNotice(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const mappedCount =
    Object.keys(inspection?.montage.mapping ?? {}).length ||
    preview?.montage_summary?.mapped_count ||
    (preview?.electrodes ? preview.electrodes.length : 0);
  const unmappedCount =
    Object.keys(inspection?.montage.spatial_exclusions ?? {}).length ||
    preview?.montage_summary?.unmapped_count ||
    0;
  const recognizedCount =
    (inspection?.channel_details.filter((r) => Boolean(r.site)).length ?? 0) ||
    preview?.montage_summary?.recognized_count ||
    mappedCount;
  const activeSourceLabel = source
    ? source.source === 'single'
      ? 'Current cleaned recording'
      : source.source === 'batch'
        ? 'Completed batch'
        : 'Research Workspace'
    : 'Not selected';

  const selectedCount = selectedChannels.length ? selectedChannels.length : mappedCount;
  const activeRegionsCount = useMemo(() => {
    const set = new Set<string>();
    for (const item of channelItems) {
      if (item.included && item.region !== 'Unknown') {
        set.add(item.region);
      }
    }
    return set.size;
  }, [channelItems]);
  const currentSpatialMode: SpatialMode = preview?.spatial_mode ?? computeSpatialMode(selectedCount, activeRegionsCount);

  return (
    <section className="grid min-w-0 gap-4" aria-label="QEEG Brain Mapping">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-secondary)]">
          Verify scalp electrode locations and explore authentic MNE band-power topographies with Welch PSD provenance.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {source && (
            <button
              type="button"
              className={ACTION_CLS + ' !min-h-9 !py-1 text-xs'}
              onClick={() => setChangingSource((v) => !v)}
            >
              <span className="inline-flex items-center gap-1.5">
                <FolderSync className="h-3.5 w-3.5" aria-hidden="true" />
                {changingSource ? 'Hide source switcher' : 'Change source'}
              </span>
            </button>
          )}
          {runId && !busy && (
            <button type="button" className={ACTION_CLS} onClick={reopen}>
              Open latest saved result
            </button>
          )}
        </div>
      </div>

      {!desktop && <p role="status">Open the Windows desktop app to process cleaned recordings.</p>}
      {notice && (
        <p role="alert" className="rounded-lg border border-[var(--status-error)] bg-[var(--status-error-bg)] p-3 text-sm text-[var(--text-primary)]">
          {notice}
        </p>
      )}
      {interactive && (
        <button type="button" className={ACTION_CLS + ' justify-self-start'} onClick={() => setInteractive(false)}>
          Back to mapping setup
        </button>
      )}

      <div className={interactive ? 'hidden' : 'grid gap-4'}>
        {/* TOP BAR / SOURCE SWITCHER */}
        {(!source || changingSource) && (
          <section aria-label="Data Source Switcher" className={`${SURFACE_CLS} grid gap-3 p-3.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Select Data Source</h2>
              {source && (
                <button
                  type="button"
                  className={ACTION_CLS + ' !min-h-8 !py-1 text-xs'}
                  onClick={() => setChangingSource(false)}
                >
                  Close
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={ACTION_CLS}
                disabled={!recordingId || !desktop || !!busy}
                onClick={() => recordingId && load({ source: 'single', single_id: recordingId })}
              >
                Use current cleaned recording
              </button>
              <button type="button" className={ACTION_CLS} disabled={!desktop || !!busy} onClick={() => void choose('batch')}>
                Open completed batch
              </button>
              <button type="button" className={ACTION_CLS} disabled={!desktop || !!busy} onClick={() => void choose('workspace')}>
                Open Research Workspace
              </button>
            </div>

            {catalog && (
              <div className="grid gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                  <span className="font-medium text-[var(--text-primary)]">Active: {activeSourceLabel}</span>
                  <span className="text-[var(--text-secondary)]">{catalog.records.length} eligible recordings</span>
                </div>

                {catalog.unavailable.length > 0 && (
                  <details className="break-words text-xs text-[var(--text-secondary)]">
                    <summary className="min-h-11 cursor-pointer py-2">
                      Unavailable recordings ({catalog.unavailable.length})
                    </summary>
                    <ul className="mt-1 grid gap-1 pl-4">
                      {catalog.unavailable.map((row) => (
                        <li key={row.recording_id}>{recordLabel(row)} · {row.reason}</li>
                      ))}
                    </ul>
                  </details>
                )}

                {catalog.records.length > 0 && (
                  <label className="grid gap-1 text-xs">
                    Recording
                    <select
                      className={CONTROL_CLS + ' text-xs'}
                      value={record}
                      onChange={(event) => {
                        const nextRecId = event.target.value;
                        setRecord(nextRecId);
                        setCondition('');
                        setTimeStart('');
                        setTimeEnd('');
                        setInspection(undefined);
                        const saved = loadSavedMontage(nextRecId);
                        if (saved) {
                          setStandard(saved.standard);
                          setReviewer(saved.reviewer);
                          setAliases(saved.aliases);
                          setUseProposals(saved.useProposals);
                          setAllowSubset(saved.allowSubset);
                        }
                        if (source) {
                          let payload: Record<string, unknown> = {};
                          if (saved?.standard && saved.reviewer.trim()) {
                            try {
                              payload = buildMontagePayload(saved);
                            } catch {
                              payload = {};
                            }
                          }
                          void quietInspect(source, nextRecId, payload);
                        }
                      }}
                    >
                      {catalog.records.map((row) => (
                        <option key={row.recording_id} value={row.recording_id}>{recordLabel(row)}</option>
                      ))}
                    </select>
                  </label>
                )}

                {!!current?.conditions.length && (
                  <label className="grid gap-1 text-xs">
                    Verified condition
                    <select className={CONTROL_CLS + ' text-xs'} value={condition} onChange={(e) => setCondition(e.target.value)}>
                      <option value="">All retained EEG</option>
                      {current.conditions.map((name) => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                )}

                {current && source?.source !== 'single' && (
                  <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                    <summary className="min-h-11 cursor-pointer py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                      Batch selections &amp; pre/post comparison ({selections.length || 1} queued)
                    </summary>
                    <div className="mt-2 grid gap-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={ACTION_CLS}
                          disabled={!selected || selections.length >= 128 || selections.some((e) => JSON.stringify(e) === JSON.stringify(selected))}
                          onClick={() => selected && setSelections([...selections, selected])}
                        >
                          Add selection
                        </button>
                        {catalog.records.length > 1 && catalog.records.length <= 128 && !pair && (
                          <button
                            type="button"
                            className={ACTION_CLS}
                            onClick={() => setSelections(catalog.records.map((row) => ({ recording_id: row.recording_id })))}
                          >
                            Add all eligible
                          </button>
                        )}
                      </div>
                      <label className="flex min-h-11 items-center gap-2 text-xs">
                        <input type="checkbox" checked={pair} onChange={(e) => setPair(e.target.checked)} />
                        Compare two reviewed selections
                      </label>
                      {pair && (
                        <label className="grid gap-1 text-xs">
                          Pair reviewer
                          <input
                            className={CONTROL_CLS + ' text-xs'}
                            value={pairReviewer}
                            maxLength={80}
                            onChange={(e) => setPairReviewer(e.target.value)}
                          />
                        </label>
                      )}
                    </div>
                  </details>
                )}
              </div>
            )}
          </section>
        )}

        {/* CONTEXT BAR */}
        {current && !changingSource && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-[var(--text-primary)]">{recordLabel(current)}</span>
              {inspection && (
                <span className="text-[var(--text-secondary)]">
                  {inspection.passband_hz.join('–')} Hz · {inspection.reference} ref
                  {inspection.duration_s ? ` · ${inspection.duration_s.toFixed(1)} s` : ''}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-secondary)]">
                {recognizedCount} recognized · <span className="text-[var(--status-success)]">{mappedCount} mapped</span> · <span className="text-[var(--status-warning)]">{unmappedCount} excluded</span>
              </span>
              <span
                className={`rounded px-2 py-0.5 font-semibold text-[11px] ${
                  currentSpatialMode === 'full_scalp'
                    ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                    : currentSpatialMode === 'regional'
                      ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                      : 'bg-[#2E203B] text-[#B084CC]'
                }`}
              >
                Mode: {currentSpatialMode === 'full_scalp' ? 'Full Scalp' : currentSpatialMode === 'regional' ? 'Regional' : 'Sensor-Level'}
              </span>
            </div>
          </div>
        )}

        {/* SECTION B: ELECTRODE & MONTAGE REVIEW */}
        {current && (
          <section aria-label="Electrode and Montage Review" className={`${SURFACE_CLS} grid content-start gap-3 p-3.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Electrode &amp; Montage Review</h2>
              <button
                type="button"
                className={ACTION_CLS + ' !min-h-8 !py-1 text-xs'}
                disabled={!desktop || !!busy}
                onClick={() => {
                  setMontageModalError('');
                  setMontageModalOpen(true);
                }}
              >
                Review Electrode Mapping
              </button>
            </div>

            <div className="grid gap-3">
              <div className="grid items-start gap-2 sm:grid-cols-2">
                <label className="grid gap-1 text-xs">
                  Electrode positions
                  <select
                    className={CONTROL_CLS + ' text-xs'}
                    value={standard}
                    onChange={(event) => {
                      const nextStandard = event.target.value;
                      setStandard(nextStandard);
                      setInspection(undefined);
                      if (nextStandard && !reviewer.trim()) {
                        setTimeout(() => focusReviewer(), 0);
                      }
                    }}
                  >
                    <option value="">Digitized head coordinates</option>
                    <option value="standard_1020">Reviewed standard 10–20</option>
                    <option value="standard_1005">Reviewed standard 10–05</option>
                  </select>
                </label>

                {standard && (
                  <div className="grid gap-1 text-xs">
                    <label htmlFor="qeeg-montage-reviewer" className="font-medium">
                      Montage reviewer <span className="text-xs font-normal text-[var(--status-error)]">(required)</span>
                    </label>
                    <input
                      id="qeeg-montage-reviewer"
                      ref={reviewerInputRef}
                      className={missingReviewer ? `${CONTROL_CLS} text-xs !border-[var(--accent-primary)]` : `${CONTROL_CLS} text-xs`}
                      value={reviewer}
                      maxLength={80}
                      required
                      placeholder="e.g. Dr. Researcher"
                      aria-invalid={missingReviewer || undefined}
                      aria-describedby="qeeg-reviewer-help"
                      onChange={(e) => {
                        setReviewer(e.target.value);
                        setInspection(undefined);
                        setNotice('');
                      }}
                    />
                    <span id="qeeg-reviewer-help" className={missingReviewer ? 'text-[11px] text-[var(--status-warning)]' : 'text-[11px] text-[var(--text-secondary)]'}>
                      {missingReviewer
                        ? "Enter the reviewing researcher's name before inspecting electrodes or generating scalp maps."
                        : 'Recorded in methods.json for montage provenance.'}
                    </span>
                  </div>
                )}
              </div>

              {standard && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <label className="flex min-h-8 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={useProposals}
                      onChange={(e) => {
                        setUseProposals(e.target.checked);
                        setInspection(undefined);
                      }}
                    />
                    Use reviewed scalp-site proposals from recorded labels
                  </label>
                  <label className="flex min-h-8 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={allowSubset}
                      onChange={(e) => {
                        setAllowSubset(e.target.checked);
                        setInspection(undefined);
                      }}
                    />
                    Omit unmapped channels from the scalp interpolation
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={ACTION_CLS + ' !min-h-8 !py-1 text-xs'} disabled={!desktop || !!busy} onClick={inspect}>
                  Inspect electrodes
                </button>
                {inspection?.duration_s && (
                  <button
                    type="button"
                    className={ACTION_CLS + ' !min-h-8 !py-1 text-xs'}
                    disabled={!desktop || !!busy}
                    onClick={() => setInteractive(true)}
                  >
                    Open linked signal explorer
                  </button>
                )}
              </div>

              {inspection && (
                <div className="grid gap-1.5 break-words rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                  <strong className={inspection.montage.issue ? 'text-[var(--status-warning)]' : 'text-[var(--status-success)]'}>
                    {inspection.montage.issue
                      ? [inspection.montage.code, inspection.montage.issue].filter(Boolean).join(' · ')
                      : `Verified geometry · ${inspection.montage.source}`}
                  </strong>
                  {Object.keys(inspection.montage.spatial_exclusions ?? {}).length > 0 && (
                    <span className="text-[var(--text-secondary)]">
                      Unverified spatial positions · {Object.keys(inspection.montage.spatial_exclusions ?? {}).join(', ')}
                    </span>
                  )}
                  {inspection.montage.code === 'MONTAGE_REVIEW_REQUIRED' &&
                    inspection.channel_details.some((r) => r.site) && (
                      <button type="button" className={ACTION_CLS + ' justify-self-start !min-h-8 !py-1 text-xs'} onClick={applyStandard1020Proposals}>
                        Load reviewed standard 10–20 proposals
                      </button>
                    )}
                  <details>
                    <summary className="min-h-8 cursor-pointer py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                      Review channel positions and reference labels
                    </summary>
                    <div className="max-h-48 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] mt-1">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-[var(--bg-surface-raised)] text-[var(--text-secondary)]">
                          <tr>
                            {['Original', 'Proposed Site', 'Ref', 'Region', 'QC', 'Coordinate (m)'].map((col) => (
                              <th key={col} scope="col" className="px-2 py-1.5 font-semibold">{col}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]">
                          {inspection.channel_details.map((row) => (
                            <tr key={row.channel}>
                              <th scope="row" className="px-2 py-1.5 font-mono text-[var(--text-primary)]">{row.channel}</th>
                              <td className="px-2 py-1.5">{inspection.montage.mapping[row.channel] ?? row.site ?? 'unmapped'}</td>
                              <td className="px-2 py-1.5 text-[var(--text-secondary)]">{row.reference ?? '—'}</td>
                              <td className="px-2 py-1.5 text-[var(--text-secondary)]">{row.region}</td>
                              <td className="px-2 py-1.5">{row.qc}</td>
                              <td className="px-2 py-1.5 font-mono text-[var(--text-secondary)]">
                                {row.coordinate_m ? row.coordinate_m.map((v) => v.toFixed(3)).join(', ') : 'Not verified'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
              )}
            </div>
          </section>
        )}

        {/* COMPACT CONFIGURATION TOOLBAR */}
        {current && (
          <div className={`${SURFACE_CLS} grid gap-3 p-3`} data-onboarding="qeeg-toolbar">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Left: Presets, Metric, Scale, Interval */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 text-xs">
                  <label htmlFor="qeeg-preset-select" className="text-[var(--text-secondary)]">Band preset:</label>
                  <select
                    id="qeeg-preset-select"
                    aria-label="Band preset"
                    className={CONTROL_CLS + ' !min-h-9 !py-1 text-xs'}
                    value={preset}
                    onChange={(event) => {
                      const next = event.target.value as 'research' | 'limited_gamma' | 'four_band' | 'eeg32';
                      setPreset(next);
                      if (next === 'eeg32') {
                        setBands(EEG32_PRESET);
                        setReference([0.8, 30]);
                      } else if (next === 'limited_gamma') {
                        setBands(LIMITED_GAMMA_PRESET);
                        setReference([1, 40]);
                      } else if (next === 'four_band') {
                        setBands(FOUR_BAND_PRESET);
                        setReference([1, 30]);
                      } else {
                        setBands(DEFAULT_BANDS);
                        setReference([1, 45]);
                      }
                    }}
                  >
                    <option value="research">Research 5-band (30–45 Hz Gamma)</option>
                    <option value="limited_gamma">Research 5-band (30–40 Hz Gamma)</option>
                    <option value="four_band">Research 4-band (1–30 Hz)</option>
                    <option value="eeg32">EEG32 6-band</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <label htmlFor="qeeg-metric-select" className="text-[var(--text-secondary)]">Metric:</label>
                  <select
                    id="qeeg-metric-select"
                    aria-label="Power metric"
                    className={CONTROL_CLS + ' !min-h-9 !py-1 text-xs'}
                    value={metric}
                    onChange={(e) => {
                      const nextMetric = e.target.value as PowerMetric;
                      setMetric(nextMetric);
                      if (nextMetric === 'log_power_db') setShowLog(true);
                    }}
                  >
                    <option value="absolute_uv2">Absolute (µV²)</option>
                    <option value="relative_percent">Relative (%)</option>
                    <option value="log_power_db">Log Power (dB)</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <label htmlFor="qeeg-scale-select" className="text-[var(--text-secondary)]">Scale:</label>
                  <select
                    id="qeeg-scale-select"
                    aria-label="Color scale"
                    className={CONTROL_CLS + ' !min-h-9 !py-1 text-xs'}
                    value={colorScale}
                    onChange={(e) => setColorScale(e.target.value as ColorScaleMode)}
                  >
                    <option value="independent">Independent</option>
                    <option value="shared">Shared</option>
                  </select>
                </div>

                {source?.source !== 'single' && (catalog?.records.length ?? 0) > 1 && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <label htmlFor="qeeg-batch-scope-select" className="text-[var(--text-secondary)]">Scope:</label>
                    <select
                      id="qeeg-batch-scope-select"
                      aria-label="Batch execution scope"
                      className={CONTROL_CLS + ' !min-h-9 !py-1 text-xs'}
                      value={batchAll ? 'all' : 'single'}
                      onChange={(e) => setBatchAll(e.target.value === 'all')}
                    >
                      <option value="all">All batch recordings ({catalog?.records.length})</option>
                      <option value="single">Active recording only</option>
                    </select>
                  </div>
                )}

                <div className="flex items-center gap-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Time:</span>
                  <input
                    type="number"
                    min="0"
                    max={inspection?.duration_s ?? undefined}
                    step="any"
                    placeholder="0s"
                    aria-label="Time start in seconds"
                    value={timeStart}
                    onChange={(e) => setTimeStart(e.target.value)}
                    className={CONTROL_CLS + ' !w-16 !min-h-9 !py-1 text-xs text-center'}
                  />
                  <span className="text-[var(--border-strong)]">–</span>
                  <input
                    type="number"
                    min="0"
                    max={inspection?.duration_s ?? undefined}
                    step="any"
                    placeholder={inspection?.duration_s ? `${inspection.duration_s.toFixed(0)}s` : 'Full'}
                    aria-label="Time end in seconds"
                    value={timeEnd}
                    onChange={(e) => setTimeEnd(e.target.value)}
                    className={CONTROL_CLS + ' !w-16 !min-h-9 !py-1 text-xs text-center'}
                  />
                </div>
              </div>

              {/* Right: Channels, Montage, Settings, CTA */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-onboarding="qeeg-channels"
                  data-onboarding-target="qeeg-channels"
                  className={`${ACTION_CLS} !min-h-9 !py-1 text-xs ${channelSelectorOpen ? '!border-[var(--accent-primary)] text-[var(--text-primary)]' : ''}`}
                  onClick={() => setChannelSelectorOpen((v) => !v)}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>Channels</span>
                    <span className="rounded bg-[var(--bg-surface-raised)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                      {selectedChannels.length ? selectedChannels.length : mappedCount}/{recognizedCount}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  data-onboarding="qeeg-montage"
                  data-onboarding-target="qeeg-montage"
                  className={`${ACTION_CLS} !min-h-9 !py-1 text-xs ${missingReviewer ? '!border-[var(--status-warning)] text-[var(--status-warning)]' : ''}`}
                  onClick={() => {
                    setMontageModalError('');
                    setMontageModalOpen(true);
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>Montage: {standard ? '10–20' : 'Needed'}</span>
                    {missingReviewer && <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-warning)]" aria-hidden="true" />}
                  </span>
                </button>

                <button
                  type="button"
                  className={`${ACTION_CLS} !min-h-9 !py-1 text-xs ${techDrawerOpen ? '!border-[var(--text-secondary)]' : ''}`}
                  onClick={() => setTechDrawerOpen((v) => !v)}
                  title="Welch & Figure settings"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                {!inspection && current && (
                  <button
                    type="button"
                    className={ACTION_CLS + ' !min-h-9 !py-1 text-xs'}
                    onClick={inspect}
                    title="Inspect electrode coordinates"
                  >
                    Inspect
                  </button>
                )}

                {inspection?.duration_s && (
                  <button
                    type="button"
                    className={ACTION_CLS + ' !min-h-9 !py-1 text-xs'}
                    onClick={() => setInteractive(true)}
                    title="Open linked signal explorer"
                  >
                    Signal Explorer
                  </button>
                )}

                {onInterpretResults && preview && preview.rows.length > 0 && (
                  <button
                    type="button"
                    className={ACTION_CLS + ' !min-h-9 !py-1 text-xs'}
                    onClick={() => {
                      const bandSummaryUv2: Record<string, number> = {};
                      const bandSummaryRel: Record<string, number> = {};
                      const unavailableBands: string[] = [];
                      for (const bandName of ['delta', 'theta', 'alpha', 'beta', 'gamma']) {
                        const elig = preview.band_eligibility?.[bandName];
                        if (elig && elig.code === 'OUTSIDE_EFFECTIVE_PASSBAND') {
                          unavailableBands.push(bandName);
                          continue;
                        }
                        const matched = preview.rows.filter(
                          (row) => row.band.toLowerCase() === bandName && typeof row.absolute_uv2 === 'number',
                        );
                        if (matched.length > 0) {
                          bandSummaryUv2[bandName] =
                            matched.reduce((acc, row) => acc + (row.absolute_uv2 ?? 0), 0) / matched.length;
                          const relMatched = matched.filter((row) => typeof row.relative_percent === 'number');
                          if (relMatched.length > 0) {
                            bandSummaryRel[bandName] =
                              relMatched.reduce((acc, row) => acc + (row.relative_percent ?? 0), 0) / relMatched.length;
                          }
                        }
                      }
                      const ident = preview.montage_summary?.identity;
                      const resolvedRecId = ident?.recording_id ?? selected?.recording_id;
                      onInterpretResults({
                        scopeKey: `qeeg:${resolvedRecId ?? 'active'}`,
                        recordingId: resolvedRecId,
                        participantId: ident?.participant_id ?? undefined,
                        sessionId: ident?.session_id ?? undefined,
                        analysisKind: 'qeeg_topomap',
                        label: ident ? `${ident.participant_id} / ${ident.session_id} QEEG` : 'QEEG Topographic Analysis',
                        autoPrompt: 'Interpret these QEEG band powers, spectral ratios, and any unavailable frequency bands using verified EV-* references.',
                        qeegSummary: {
                          band_summary_uv2: bandSummaryUv2,
                          band_summary_rel_pct: bandSummaryRel,
                          unavailable_bands: unavailableBands,
                          n_channels_mapped: preview.montage_summary?.mapped_count,
                          passband_hz: preview.montage_summary?.passband_hz ?? inspection?.passband_hz,
                        },
                        nonce: Date.now(),
                      });
                    }}
                  >
                    Interpret results
                  </button>
                )}

                <div data-onboarding="qeeg-generate" data-onboarding-target="qeeg-generate">
                  <ActionButton
                    variant="primary"
                    className="!min-h-9 !py-1 text-xs font-semibold"
                    loading={!!busy}
                    loadingLabel={toAnalyze.length > 1 ? 'Analyzing Batch...' : 'Analyzing...'}
                    disabled={!canRun || !desktop}
                    icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => run()}
                  >
                    {toAnalyze.length > 1
                      ? `Analyze batch (${toAnalyze.length})`
                      : pair
                        ? 'Analyze comparison'
                        : 'Analyze'}
                  </ActionButton>
                </div>
              </div>
            </div>

            {/* Collapsible Channels Drawer */}
            {channelSelectorOpen && (
              <div className="mt-2 border-t border-[var(--border-default)] pt-3">
                <QeegChannelSelector
                  channels={channelItems}
                  selectedChannels={selectedChannels.length ? selectedChannels : channelItems.filter((c) => c.eligible).map((c) => c.channel)}
                  onChangeSelected={setSelectedChannels}
                  spatialMode={currentSpatialMode}
                />
              </div>
            )}

            {/* Welch and figure settings disclosure */}
            <details
              open={techDrawerOpen}
              onToggle={(e) => setTechDrawerOpen((e.target as HTMLDetailsElement).open)}
              className="mt-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-1 text-sm"
            >
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Welch and figure settings</span>
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-3 pb-2 md:grid-cols-4 lg:grid-cols-6 text-xs">
                <label className="grid gap-1 text-xs">
                  Window (s)
                  <input className={CONTROL_CLS} type="number" min="1" max="16" step=".5" value={windowS} onChange={(e) => setWindowS(e.target.valueAsNumber)} />
                </label>
                <label className="grid gap-1 text-xs">
                  Overlap (%)
                  <input className={CONTROL_CLS} type="number" min="0" max="75" value={overlap} onChange={(e) => setOverlap(e.target.valueAsNumber)} />
                </label>
                <label className="grid gap-1 text-xs">
                  FFT length
                  <select className={CONTROL_CLS} value={fft} onChange={(e) => setFft(Number(e.target.value))}>
                    {[1, 2, 4].map((n) => <option key={n} value={n}>{n}× window</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs">
                  Contours
                  <input className={CONTROL_CLS} type="number" min="0" max="8" value={contours} onChange={(e) => setContours(e.target.valueAsNumber)} />
                </label>
                <label className="grid gap-1 text-xs">
                  Interpolation
                  <select className={CONTROL_CLS} value={interpolation} onChange={(e) => setInterpolation(e.target.value as InterpolationMode)}>
                    <option value="linear">Linear</option>
                    <option value="cubic">Cubic</option>
                    <option value="nearest">Nearest</option>
                  </select>
                </label>
                <div className="col-span-full flex flex-wrap gap-4 pt-1 text-xs">
                  <label className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} />
                    Label electrodes
                  </label>
                  <label className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" checked={showMarkers} onChange={(e) => setShowMarkers(e.target.checked)} />
                    Show electrode markers
                  </label>
                  <label className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" checked={showLog} onChange={(e) => setShowLog(e.target.checked)} />
                    Include log power (dB re 1 µV²)
                  </label>
                </div>
              </div>
            </details>
          </div>
        )}

        {/* STALE CONFIGURATION BANNER */}
        {isStale && !needsMontageReview && !missingReviewer && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-warning)]/60 bg-[var(--status-warning-bg)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[var(--status-warning)] shrink-0" aria-hidden="true" />
              <span>Configuration changed since this figure was generated. Refresh to recompute MNE spectral values.</span>
            </div>
            <button
              type="button"
              className={PRIMARY_CLS + ' !min-h-8 !py-1 text-xs font-medium'}
              disabled={!!busy}
              onClick={() => run()}
            >
              Refresh Maps
            </button>
          </div>
        )}

        {/* SECTION D: BRAIN MAP RESULTS (MAIN VISUAL STAGE) */}
        <section aria-label="QEEG results" aria-busy={!!busy} className={`${SURFACE_CLS} grid content-start gap-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-[var(--text-primary)]">D. Brain Map Results · Figures and channel power</h2>
            {(!result && runId && !busy) && (
              <button type="button" className={ACTION_CLS} onClick={() => run(runId)}>
                Resume latest job
              </button>
            )}
          </div>

          {busy && (
            <div className="grid gap-3">
              <div role="status" className="grid gap-2 text-sm">
                <p>{jobId ? stage : busy}</p>
                {jobId && (
                  <progress className="h-2 w-full accent-[var(--accent-primary)]" aria-label="QEEG background job" max={100} value={progress ?? undefined} />
                )}
              </div>
              <QeegTopomapSkeleton />
            </div>
          )}

          {!result && !busy && (
            <p className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)] p-6 text-center text-sm text-[var(--text-secondary)]">
              Select cleaned EEG and click <strong>Generate QEEG</strong> to render MNE spectral topographies and inspect per-electrode Welch PSDs.
            </p>
          )}

          {result && result.items.length > 1 && (
            <BatchResultsExplorer
              result={result}
              activeItem={activeItem}
              busy={!!busy}
              onSelectPreview={(item) => {
                setActiveItem(item);
                openPreview(item);
              }}
              onOpenExportModal={(scope) => {
                setExportModalScope(scope);
                setExportModalOpen(true);
              }}
              selectedItems={batchSelectedItems}
              onToggleSelectItem={handleToggleSelectItem}
              onToggleSelectAll={handleToggleSelectAll}
              onInterpretBatch={
                onInterpretResults
                  ? () =>
                      onInterpretResults({
                        scopeKey: `batch_qeeg:${runId ?? 'latest'}`,
                        qeegRunId: runId || undefined,
                        batchMode: true,
                        analysisKind: 'batch_qeeg',
                        label: `Batch QEEG (${result.items.filter((i) => i.status === 'MAPPED').length} participants)`,
                        autoPrompt:
                          'Summarize cohort brain maps, participant differences, excluded recordings, and limitations.',
                        nonce: Date.now(),
                      })
                  : undefined
              }
            />
          )}

          {result && result.items.length === 1 && result.items.map((item) => (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] py-2" key={item.item}>
              <div className="min-w-0 break-words text-sm">
                <strong>{item.label}</strong>
                <p className="text-[var(--text-secondary)]">{item.status === 'MAPPED' ? 'Figure and tables ready' : item.issue}</p>
              </div>
              {item.status !== 'FAILED' && (
                <button type="button" disabled={!!busy} className={ACTION_CLS} onClick={() => openPreview(item.item)}>
                  View results
                </button>
              )}
            </div>
          ))}

          {needsMontageReview && !preview?.png && !busy && (
            <div className="grid gap-2 rounded-lg border border-[var(--status-warning)] bg-[var(--status-warning-bg)] p-4 text-sm text-[var(--text-primary)]">
              <strong className="text-[var(--status-warning)]">Scalp map requires reviewed Standard 10–20 montage</strong>
              <p>
                EDF/BDF recordings do not embed 3D digitized head coordinates. Apply reviewed Standard 10–20 mapping (parses 10–20 scalp labels and omits unmapped channels like Add_lead), enter Montage reviewer, then click Generate QEEG.
              </p>
              <div className="flex flex-wrap gap-2">
                {!standard || !useProposals || !allowSubset ? (
                  <button type="button" className={PRIMARY_CLS} onClick={applyStandard1020Proposals}>
                    Setup Standard 10–20 for EEG32
                  </button>
                ) : missingReviewer ? (
                  <button type="button" className={PRIMARY_CLS} onClick={focusReviewer}>
                    Focus Montage reviewer
                  </button>
                ) : (
                  <button type="button" className={PRIMARY_CLS} disabled={!canRun || !!busy} onClick={() => run()}>
                    Re-run QEEG with Standard 10–20
                  </button>
                )}
                {current && (
                  <button
                    type="button"
                    className={ACTION_CLS}
                    onClick={() => {
                      setMontageModalError('');
                      setMontageModalOpen(true);
                    }}
                  >
                    Open Electrode Mapping Table
                  </button>
                )}
              </div>
            </div>
          )}

          {preview && !busy && (
            <QeegTopomapStage
              runId={runId}
              itemIndex={activeItem ?? 0}
              preview={preview}
              bandDefs={bands}
              channelDetails={inspection?.channel_details}
              metric={metric}
              onChangeMetric={setMetric}
              colorScale={colorScale}
              showMarkers={viewMarkers}
              onToggleMarkers={() => setViewMarkers((v) => !v)}
              showLabels={viewLabels}
              onToggleLabels={() => setViewLabels((v) => !v)}
              showValues={showValues}
              onToggleValues={() => setShowValues((v) => !v)}
              hasLogPower={preview.rows.some((r) => r.log_power_db != null)}
              onRequestLogPower={() => run(undefined, { logPower: true, nextMetric: 'log_power_db' })}
              onNotice={setNotice}
              onSelectLimitedGamma={() => {
                setPreset('limited_gamma');
                setBands(LIMITED_GAMMA_PRESET);
                setReference([1, 40]);
                void run(undefined, {
                  bands: LIMITED_GAMMA_PRESET,
                  reference: [1, 40],
                });
              }}
              onReprocessGamma={() => {
                setNotice(
                  'To enable full 30–45 Hz Gamma: Navigate to Preprocessing, select Gamma-Compatible (1–45 Hz) filter preset, and reprocess this recording.',
                );
              }}
            />
          )}

          <p className="text-xs text-[var(--text-secondary)]">
            {catalog?.normative ?? 'BLOCKED — VALIDATED REFERENCE REQUIRED'} · Normative Z-scores
          </p>
        </section>
      </div>

      {interactive && inspection?.duration_s && source && (
        <InteractiveQeeg
          key={record}
          source={source}
          recording={record}
          duration={inspection.duration_s}
          channelDetails={inspection.channel_details}
          condition={
            selected?.selection?.condition && typeof selected.selection.review_id === 'number'
              ? { condition: selected.selection.condition, review_id: selected.selection.review_id }
              : undefined
          }
          settings={settings()}
        />
      )}

      <QeegMontageDialog
        open={montageModalOpen}
        config={{ standard, reviewer, aliases, useProposals, allowSubset }}
        inspection={inspection}
        busy={!!busy}
        error={montageModalError}
        onClose={() => setMontageModalOpen(false)}
        onVerify={(cfg) => verifyFromDialog(cfg, false)}
        onApprove={(cfg) => verifyFromDialog(cfg, true)}
      />

      {activeOnboardingStep && (
        <AnchoredSpotlightPopover
          step={activeOnboardingStep}
          onBack={onboardingStepIndex > 0 ? () => setOnboardingStepIndex((i) => i - 1) : undefined}
          onDismissStep={handleDismissOnboardingStep}
          onMaybeLater={handleDismissOnboardingAll}
        />
      )}

      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        runId={runId}
        totalItems={result?.items.length ?? 0}
        selectedCount={batchSelectedItems.length}
        defaultScope={exportModalScope}
        onExport={handleBatchExport}
        busy={!!busy}
      />
    </section>
  );
}
