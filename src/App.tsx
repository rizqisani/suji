import { browserStorage } from './utils/workspaceStorage';
import { selectWorkspace,notifyAccountChanged } from './utils/workspaceStorage';
import { AccountsModal } from './components/AccountsModal';
import type { AccountIdentity } from './types/account';
import { getMatchingNumbering, getNextExamQuestionNumber, renumberExamQuestions } from './utils/matchingLayout';
import React, { useState, useEffect, lazy, Suspense } from 'react';
import {
  ExamPackage,
  SchoolKopConfig,
  QuestionType,
} from './types/exam';
import {
  loadSavedExams,
  saveExamToBank,
  saveMultipleExamsToBank,
  deleteExamFromBank,
  loadSavedKopConfig,
  saveKopConfig,
  createBlankExam,
} from './utils/storage';
import { SAMPLE_EXAMS } from './data/defaultPresets';
import { getCmcCorrectList, isMcTrueFalse } from './utils/questionHelpers';
import { Navbar, ViewTab } from './components/Navbar';
import { ExamDocumentView } from './components/ExamDocumentView';
import { AnswerKeyView } from './components/AnswerKeyView';
import { KisiKisiView } from './components/KisiKisiView';
import { ScoringRubricView } from './components/ScoringRubricView';
import { QuestionCardView } from './components/QuestionCardView';
import { StudentAnswerSheetView } from './components/StudentAnswerSheetView';
import { ExamGeneratorModal } from './components/ExamGeneratorModal';
import { TextToExamModal } from './components/TextToExamModal';
import { SchoolKopModal } from './components/SchoolKopModal';
import { SingleQuestionModal } from './components/SingleQuestionModal';
import { QuestionBankDrawer } from './components/QuestionBankDrawer';
import { PrintPdfModal } from './components/PrintPdfModal';
import { Sidebar } from './components/Sidebar';
import { AiValidateExamModal } from './components/AiValidateExamModal';
import { AiEditQuestionModal, EditableQuestionItem } from './components/AiEditQuestionModal';
import { AiGatewaySettingsModal } from './components/AiGatewaySettingsModal';
import {AiHelp} from './components/AiHelp';
import { AiReviseExamModal } from './components/AiReviseExamModal';
import { examRevisionFingerprint, saveExamRevision } from './utils/examRevision';
import { LoginScreen } from './components/LoginScreen';
import { AiGatewayConfig, loadAiGatewayConfig, parseApiResponse } from './utils/apiHelper';
import type { GradingRecord } from './types/grading';
import { APP_STATE_CHANGED_EVENT } from './utils/appStateEvents';
import { initializeAppState, syncAppState } from './utils/appStateSync';
import {
  CheckCircle2,
} from 'lucide-react';

const isDesktopApp = import.meta.env.MODE === 'desktop';
const GradingWorkspace = lazy(() => import('./components/GradingWorkspace'));
const GradingDashboard = lazy(() => import('./components/GradingDashboard'));

export default function App() {
  const [authStatus, setAuthStatus] = useState<'loading' | 'login' | 'error' | 'ready'>('loading');
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [authError, setAuthError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [identity,setIdentity]=useState<AccountIdentity|null>(null);
  const [isAccountsOpen,setIsAccountsOpen]=useState(false);
  const [exams, setExams] = useState<ExamPackage[]>([]);
  const [currentExam, setCurrentExam] = useState<ExamPackage>(SAMPLE_EXAMS[0]);
  const [kopConfig, setKopConfig] = useState<SchoolKopConfig>(loadSavedKopConfig());
  const [aiGatewayConfig, setAiGatewayConfig] = useState<AiGatewayConfig | null>(() =>
    loadAiGatewayConfig()
  );
  const [activeTab, setActiveTab] = useState<ViewTab>('naskah');
  const [workspace, setWorkspace] = useState<'documents' | 'grading' | 'dashboard'>('documents');
  const [gradingInitialRecord, setGradingInitialRecord] = useState<GradingRecord | null>(null);
  const [gradingDirty, setGradingDirty] = useState(false);

  const openDocumentAction = (action: () => void) => {
    if (workspace === 'grading' && gradingDirty && !window.confirm('Ada unggahan, proses, atau tinjauan yang belum disimpan. Tutup pemeriksaan dan lanjutkan?')) return;
    setGradingDirty(false);
    setWorkspace('documents');
    action();
  };

  // Modals
  const [isGeneratorOpen, setIsGeneratorOpen] = useState(false);
  const [isTextToExamOpen, setIsTextToExamOpen] = useState(false);
  const [isKopModalOpen, setIsKopModalOpen] = useState(false);
  const [isBankDrawerOpen, setIsBankDrawerOpen] = useState(false);
  const [isSingleQuestionModalOpen, setIsSingleQuestionModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isAiGatewaySettingsOpen, setIsAiGatewaySettingsOpen] = useState(false);
  const [isAiHelpOpen,setIsAiHelpOpen]=useState(false);
  const [aiWelcomeDismissed,setAiWelcomeDismissed]=useState(false);
  useEffect(()=>{const open=()=>setIsAiHelpOpen(true);window.addEventListener('suji-ai-setup-required',open);return()=>window.removeEventListener('suji-ai-setup-required',open);},[]);
  const [isValidateModalOpen, setIsValidateModalOpen] = useState(false);
  const [isReviseExamOpen, setIsReviseExamOpen] = useState(false);
  const [auditEditTarget, setAuditEditTarget] = useState<EditableQuestionItem | null>(null);
  const [auditEditInstruction, setAuditEditInstruction] = useState('');

  // Foldable Sidebar state
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = browserStorage.getItem('siujian_sidebar_collapsed');
      return saved !== null ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileSidebarOpen((prev) => !prev);
    } else {
      setIsSidebarCollapsed((prev) => {
        const next = !prev;
        try {
          browserStorage.setItem('siujian_sidebar_collapsed', JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  };

  // Toast message
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const prepareAuthenticatedApp = async (session?:AccountIdentity) => {
    if(!isDesktopApp){
      if(!session?.user?.id||!session.workspace?.id)throw new Error('Informasi ruang kerja belum tersedia. Muat ulang aplikasi.');
      selectWorkspace(session.workspace.id);setIdentity(session);
    }
    await initializeAppState();
    const loaded=loadSavedExams();setExams(loaded);setCurrentExam(loaded[0]||createBlankExam());setKopConfig(loadSavedKopConfig());
    setAiGatewayConfig(loadAiGatewayConfig());
    setAuthError('');
    setAuthStatus('ready');
  };

  useEffect(() => {
    let active = true;
    if (isDesktopApp) {
      prepareAuthenticatedApp().catch((error) => {
        if (!active) return;
        setAuthError(error instanceof Error ? error.message : 'Tidak dapat memuat database lokal.');
        setAuthStatus('error');
      });
      return () => {
        active = false;
      };
    }

    fetch('/api/auth/session')
      .then(async (response) => {
        if (!response.ok) throw new Error(`Gagal memeriksa sesi (HTTP ${response.status}).`);
        return response.json();
      })
      .then(async (session) => {
        if (!active) return;
        if (!session.authenticated) {
          setAuthStatus('login');
          return;
        }
        await prepareAuthenticatedApp(session);
      })
      .catch((error) => {
        if (!active) return;
        setAuthError(error instanceof Error ? error.message : 'Tidak dapat menghubungi server.');
        setAuthStatus('error');
      });
    return () => {
      active = false;
    };
  }, [startupAttempt]);

  const handleLogin = async (username: string, password: string) => {
    setIsLoggingIn(true);
    setAuthError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Login gagal.');
      }
      notifyAccountChanged();window.location.reload();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Login gagal menghubungi server.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (isDesktopApp) return;
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error(`Gagal keluar (HTTP ${response.status}).`);
      notifyAccountChanged();window.location.reload();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal keluar dari aplikasi.');
    }
  };

  // Load initial data after server state has been restored.
  useEffect(() => {
    if (authStatus !== 'ready') return;
    const loaded = loadSavedExams();
    setExams(loaded);
    if (loaded.length > 0) {
      setCurrentExam(loaded[0]);
    }
    const savedKop = loadSavedKopConfig();
    setKopConfig(savedKop);
  }, [authStatus]);

  useEffect(() => {
    if (authStatus !== 'ready') return;
    let timer: ReturnType<typeof setTimeout>;
    const handleStateChange = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        syncAppState().catch((error) => {
          showToast(
            `Data tersimpan di browser, tetapi gagal disinkronkan ke server: ${
              error instanceof Error ? error.message : 'kesalahan tidak diketahui'
            }`
          );
        });
      }, 400);
    };
    window.addEventListener(APP_STATE_CHANGED_EVENT, handleStateChange);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(APP_STATE_CHANGED_EVENT, handleStateChange);
    };
  }, [authStatus]);

  // Sync Kop changes to the active exam
  const handleSaveKop = (newKop: SchoolKopConfig) => {
    setKopConfig(newKop);
    saveKopConfig(newKop);
    const updated = { ...currentExam, kopConfig: newKop };
    setCurrentExam(updated);
    saveExamToBank(updated);
    setExams(loadSavedExams());
    showToast('Kop surat dan identitas sekolah berhasil diperbarui.');
  };

  // When a new exam is generated via AI or Text
  const handleExamGenerated = (newExam: ExamPackage) => {
    const withKop = { ...newExam, kopConfig };
    setCurrentExam(withKop);
    saveExamToBank(withKop);
    setExams(loadSavedExams());
    setActiveTab('naskah');
    showToast('Naskah soal lengkap berhasil dibuat dan disimpan!');
  };

  // When teacher edits questions in the document view
  const handleUpdateExam = (updated: ExamPackage) => {
    setCurrentExam(updated);
    saveExamToBank(updated);
    setExams(loadSavedExams());
  };

  const handleApplyAuditQuestionRevision = (type: QuestionType, revisedItem: any) => {
    const now = new Date().toISOString();
    let updated: ExamPackage = { ...currentExam, updatedAt: now };
    if (type === 'multipleChoice') {
      updated.multipleChoice = currentExam.multipleChoice.map((q) =>
        q.id === revisedItem.id ? { ...q, ...revisedItem, id: q.id, number: q.number } : q
      );
    } else if (type === 'complexMultipleChoice') {
      updated.complexMultipleChoice = currentExam.complexMultipleChoice.map((q) =>
        q.id === revisedItem.id ? { ...revisedItem, id: q.id, number: q.number } : q
      );
    } else if (type === 'matching') {
      updated.matching = currentExam.matching.map((q) =>
        q.id === revisedItem.id ? { ...q, ...revisedItem, numbering: getMatchingNumbering(q), id: q.id, number: q.number } : q
      );
    } else if (type === 'shortAnswer') {
      updated.shortAnswer = currentExam.shortAnswer.map((q) =>
        q.id === revisedItem.id ? { ...q, ...revisedItem, id: q.id, number: q.number } : q
      );
    } else if (type === 'essay') {
      updated.essay = currentExam.essay.map((q) =>
        q.id === revisedItem.id ? { ...q, ...revisedItem, id: q.id, number: q.number } : q
      );
    }
    handleUpdateExam(type === 'matching' ? renumberExamQuestions(updated) : updated);
    showToast(`Soal No. ${revisedItem.number} berhasil diperbarui dari hasil audit AI.`);
  };

  // Add individual question from AI single question modal
  const handleAddSingleQuestion = (type: QuestionType, qObj: any) => {
    let updated = { ...currentExam };
    if (type === 'multipleChoice') {
      updated.multipleChoice = [...updated.multipleChoice, qObj];
    } else if (type === 'complexMultipleChoice') {
      updated.complexMultipleChoice = [...updated.complexMultipleChoice, qObj];
    } else if (type === 'matching') {
      updated.matching = [...updated.matching, qObj];
    } else if (type === 'shortAnswer') {
      updated.shortAnswer = [...updated.shortAnswer, qObj];
    } else if (type === 'essay') {
      updated.essay = [...updated.essay, qObj];
    }
    updated = renumberExamQuestions(updated);
    setCurrentExam(updated);
    saveExamToBank(updated);
    setExams(loadSavedExams());
    showToast(`Butir soal ${type} nomor ${qObj.number} berhasil ditambahkan!`);
  };

  // Shuffle exam to create "Paket B"
  const handleShuffleToPaketB = () => {
    const keyLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
    let seqNumber = 1;

    const shuffledMC = [...currentExam.multipleChoice]
      .sort(() => 0.5 - Math.random())
      .map((q) => {
        const keepOptionOrder = isMcTrueFalse(q) || q.variant === 'cause_effect';
        if (keepOptionOrder || !q.options || q.options.length === 0) {
          return { ...q, number: seqNumber++ };
        }
        const shuffledOptions = [...q.options].sort(() => 0.5 - Math.random());
        const oldCorrectText = q.options.find((o) => o.key === q.correctAnswer)?.text;
        const rekeyedOptions = shuffledOptions.map((opt, i) => ({
          key: keyLetters[i] || opt.key,
          text: opt.text,
        }));
        const newCorrectKey =
          rekeyedOptions.find((o) => o.text === oldCorrectText)?.key || q.correctAnswer;

        return {
          ...q,
          number: seqNumber++,
          options: rekeyedOptions,
          correctAnswer: newCorrectKey,
        };
      });

    const shuffledCMC = [...currentExam.complexMultipleChoice]
      .sort(() => 0.5 - Math.random())
      .map((q) => {
        let nextOptions = q.options;
        let nextCorrectAnswer = q.correctAnswer;
        if (q.options && q.options.length > 0) {
          const oldCorrectList = getCmcCorrectList(q.correctAnswer);
          const oldCorrectTexts = new Set(
            q.options
              .filter((o) => oldCorrectList.includes(o.key.trim().toUpperCase()))
              .map((o) => o.text)
          );
          const shuffledOpts = [...q.options].sort(() => 0.5 - Math.random());
          nextOptions = shuffledOpts.map((opt, i) => ({
            key: keyLetters[i] || opt.key,
            text: opt.text,
          }));
          nextCorrectAnswer = nextOptions
            .filter((o) => oldCorrectTexts.has(o.text))
            .map((o) => o.key);
        }

        const nextStatements =
          q.statements && q.statements.length > 0
            ? [...q.statements].sort(() => 0.5 - Math.random())
            : q.statements;

        return {
          ...q,
          number: seqNumber++,
          options: nextOptions,
          correctAnswer: nextCorrectAnswer,
          statements: nextStatements,
        };
      });

    const shuffledMatching = [...currentExam.matching]
      .sort(() => 0.5 - Math.random())
      .map((q) => ({
        ...q,
        numbering: getMatchingNumbering(q),
        number: seqNumber++,
        pairs: [...q.pairs].sort(() => 0.5 - Math.random()),
      }));

    const shuffledSA = [...currentExam.shortAnswer]
      .sort(() => 0.5 - Math.random())
      .map((q) => ({ ...q, number: seqNumber++ }));

    const shuffledEssay = [...currentExam.essay]
      .sort(() => 0.5 - Math.random())
      .map((q) => ({ ...q, number: seqNumber++ }));

    const paketB: ExamPackage = {
      ...currentExam,
      id: `exam-paket-b-${Date.now()}`,
      examSummary: {
        ...currentExam.examSummary,
        title: currentExam.examSummary.title.includes('PAKET B')
          ? currentExam.examSummary.title
          : `${currentExam.examSummary.title} - [PAKET B]`,
      },
      multipleChoice: shuffledMC,
      complexMultipleChoice: shuffledCMC,
      matching: shuffledMatching,
      shortAnswer: shuffledSA,
      essay: shuffledEssay,
    };

    const numberedPaketB = renumberExamQuestions(paketB, 1);
    setCurrentExam(numberedPaketB);
    saveExamToBank(numberedPaketB);
    setExams(loadSavedExams());
    showToast('Naskah Paket B berhasil dibuat (soal, opsi PGK & pasangan telah diacak).');
  };

  // Next question number
  const totalExistingQuestions = getNextExamQuestionNumber(currentExam) - 1;

  if (authStatus === 'loading') {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">{isDesktopApp ? 'Memuat data lokal…' : 'Menghubungkan ke server…'}</div>;
  }
  if (authStatus === 'error') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
        <section aria-labelledby="startup-error-title" className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-8 shadow-xl">
          <h1 id="startup-error-title" className="text-xl font-black text-slate-900">SI-Ujian belum dapat dibuka</h1>
          <p className="text-sm text-slate-600">
            {isDesktopApp
              ? 'Aplikasi desktop tidak memerlukan nama pengguna atau kata sandi. Terjadi kendala saat memuat data lokal.'
              : 'Terjadi kendala saat memuat aplikasi. Silakan coba lagi.'}
          </p>
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{authError}</p>
          <button
            type="button"
            onClick={() => {
              setAuthError('');
              setAuthStatus('loading');
              setStartupAttempt((attempt) => attempt + 1);
            }}
            className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800"
          >
            Coba lagi
          </button>
        </section>
      </main>
    );
  }
  if (authStatus !== 'ready') {
    return <LoginScreen busy={isLoggingIn} error={authError} onLogin={handleLogin} />;
  }

  return (
    <div className="h-screen overflow-hidden bg-slate-100 text-slate-900 flex font-sans">

      {/* Toast Notification */}
      {toastMessage && (
        <div className="no-print fixed bottom-6 right-6 z-[60] bg-slate-900 text-white text-xs px-4 py-2.5 rounded-xl shadow-2xl flex items-center space-x-2 border border-slate-700 animate-bounce">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Full-height navigation column; it is outside the scrolling workspace. */}
      <div className="shrink-0">
        <Sidebar
          exam={currentExam}
          activeTab={activeTab}
          onTabChange={(tab) => openDocumentAction(() => setActiveTab(tab))}
          isGradingActive={workspace === 'grading'}
          onOpenGrading={() => { if (workspace !== 'grading') setGradingInitialRecord(null); setWorkspace('grading'); }}
          isDashboardActive={workspace === 'dashboard'}
          onOpenDashboard={() => openDocumentAction(() => setWorkspace('dashboard'))}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          onOpenGenerator={() => openDocumentAction(() => setIsGeneratorOpen(true))}
          onOpenTextToExam={() => openDocumentAction(() => setIsTextToExamOpen(true))}
          onOpenKopModal={() => openDocumentAction(() => setIsKopModalOpen(true))}
          onOpenBank={() => openDocumentAction(() => setIsBankDrawerOpen(true))}
          onShuffleExam={() => openDocumentAction(handleShuffleToPaketB)}
          onOpenSingleQuestionModal={() => openDocumentAction(() => setIsSingleQuestionModalOpen(true))}
          onOpenValidateModal={() => openDocumentAction(() => setIsValidateModalOpen(true))}
          onOpenReviseExam={() => openDocumentAction(() => setIsReviseExamOpen(true))}
          savedCount={exams.length}
          isMobileOpen={isMobileSidebarOpen}
          onMobileClose={() => setIsMobileSidebarOpen(false)}
        />
      </div>

      <div className="flex-1 flex min-w-0 flex-col overflow-hidden">
        <Navbar
          exam={currentExam}
          onOpenGenerator={() => openDocumentAction(() => setIsGeneratorOpen(true))}
          onOpenTextToExam={() => openDocumentAction(() => setIsTextToExamOpen(true))}
          onOpenKopModal={() => openDocumentAction(() => setIsKopModalOpen(true))}
          onOpenBank={() => openDocumentAction(() => setIsBankDrawerOpen(true))}
          onOpenPrintModal={() => openDocumentAction(() => setIsPrintModalOpen(true))}
          onOpenAiSettings={() => setIsAiGatewaySettingsOpen(true)}
          onCheckForUpdates={
            isDesktopApp && window.electronAPI
              ? async () => {
                  await window.electronAPI!.checkForUpdates();
                }
              : undefined
          }
          aiGatewayConfigured={Boolean(aiGatewayConfig)}
          onLogout={() => openDocumentAction(() => { void handleLogout(); })}
          showLogout={!isDesktopApp}
            onOpenAccounts={()=>openDocumentAction(()=>setIsAccountsOpen(true))}
            accountName={identity?.user.username}
          savedCount={exams.length}
          onToggleSidebar={handleToggleSidebar}
          isSidebarCollapsed={isSidebarCollapsed}
        />

        {/* Only the workspace scrolls; navigation and top actions remain visible. */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          {/* Main Content Area */}
          <main className="flex-1 max-w-7xl mx-auto w-full p-2 sm:p-4 space-y-3">
            {workspace === 'grading' && <Suspense fallback={<div className="p-8 text-center text-slate-500">Memuat pemeriksaan jawaban…</div>}><GradingWorkspace key={`${currentExam.id}:${gradingInitialRecord?.id || ''}`} exam={currentExam} initialRecord={gradingInitialRecord} onDirtyChange={setGradingDirty} onOpenDashboard={() => openDocumentAction(() => setWorkspace('dashboard'))} /></Suspense>}
            {workspace === 'dashboard' && <Suspense fallback={<div className="p-8 text-center text-slate-500">Memuat rekap penilaian…</div>}><GradingDashboard
              onStartGrading={() => { setGradingInitialRecord(null); setWorkspace('grading'); }}
              onOpenRecord={async (summary, signal) => {
                const { record } = await parseApiResponse<{ record: GradingRecord }>(await fetch(`/api/grading-records/${encodeURIComponent(summary.id)}`, { signal }));
                if (signal.aborted) return;
                const reference = loadSavedExams().find((exam) => exam.id === record.examId) || {
                  ...SAMPLE_EXAMS[0], id: record.examId,
                  examSummary: { ...SAMPLE_EXAMS[0].examSummary, title: record.examTitle, subject: record.subject, grade: record.grade },
                  multipleChoice: [], complexMultipleChoice: [], matching: [], shortAnswer: [], essay: [],
                };
                setCurrentExam(reference); setGradingInitialRecord(record); setGradingDirty(false); setWorkspace('grading');
              }} /></Suspense>}
            {workspace === 'documents' && <>
            {/* Dynamic Document View based on Active Tab */}
            {activeTab === 'naskah' && (
              <ExamDocumentView
                exam={currentExam}
                onUpdateExam={handleUpdateExam}
                onOpenSingleQuestionModal={() => setIsSingleQuestionModalOpen(true)}
                onShuffleExam={handleShuffleToPaketB}
                onOpenValidateModal={() => setIsValidateModalOpen(true)}
              />
            )}

            {activeTab === 'kunci' && (
              <AnswerKeyView
                exam={currentExam}
                onUpdateExam={handleUpdateExam}
                onNotify={showToast}
              />
            )}

            {activeTab === 'kisi-kisi' && (
              <KisiKisiView
                exam={currentExam}
                onUpdateExam={handleUpdateExam}
                onNotify={showToast}
              />
            )}

            {activeTab === 'rubrik' && (
              <ScoringRubricView
                exam={currentExam}
              />
            )}

            {activeTab === 'kartu-soal' && (
              <QuestionCardView
                exam={currentExam}
              />
            )}

            {activeTab === 'ljs' && (
              <StudentAnswerSheetView
                exam={currentExam}
              />
            )}
            </>}
          </main>

          {/* Footer */}
          <footer className="no-print bg-white border-t border-slate-200 py-2 px-4 text-center text-xs text-slate-500">
            <p className="font-semibold text-slate-700">
              SI-UJIAN &copy; 2024 - Generator Naskah Ujian Sekolah Otomatis Siap Cetak
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Mendukung Kurikulum Merdeka & Kurikulum 2013 · Sesuai Standar Pedoman Penulisan Soal Pusmendik Kemendikbudristek & Kemenag
            </p>
          </footer>
        </div>
      </div>


      {/* Modals */}
      <ExamGeneratorModal
        isOpen={isGeneratorOpen}
        onClose={() => setIsGeneratorOpen(false)}
        kopConfig={kopConfig}
        onExamGenerated={handleExamGenerated}
      />

      <TextToExamModal
        isOpen={isTextToExamOpen}
        onClose={() => setIsTextToExamOpen(false)}
        kopConfig={kopConfig}
        onExamGenerated={handleExamGenerated}
      />

      <SchoolKopModal
        isOpen={isKopModalOpen}
        onClose={() => setIsKopModalOpen(false)}
        config={kopConfig}
        onSave={handleSaveKop}
      />

      <SingleQuestionModal
        isOpen={isSingleQuestionModalOpen}
        onClose={() => setIsSingleQuestionModalOpen(false)}
        subject={currentExam.examSummary.subject}
        grade={currentExam.examSummary.grade}
        nextNumber={totalExistingQuestions + 1}
        optionsCount={
          currentExam.examSummary.schoolLevel === 'SMA' ||
          currentExam.examSummary.schoolLevel === 'SMK' ||
          currentExam.examSummary.schoolLevel === 'MA'
            ? 5
            : 4
        }
        onQuestionAdded={handleAddSingleQuestion}
      />

      <QuestionBankDrawer
        isOpen={isBankDrawerOpen}
        onClose={() => setIsBankDrawerOpen(false)}
        exams={exams}
        currentExamId={currentExam.id}
        onSelectExam={(e) => setCurrentExam(e)}
        onDuplicateExam={(e) => {
          const dup: ExamPackage = {
            ...e,
            id: `exam-dup-${Date.now()}`,
            examSummary: {
              ...e.examSummary,
              title: `${e.examSummary.title} (Salinan)`,
            },
          };
          saveExamToBank(dup);
          setExams(loadSavedExams());
          setCurrentExam(dup);
          showToast('Naskah berhasil diduplikasi.');
        }}
        onDeleteExam={(id) => {
          const rem = deleteExamFromBank(id, exams);
          setExams(rem);
          if (currentExam.id === id) {
            setCurrentExam(rem[0] || SAMPLE_EXAMS[0]);
          }
          showToast('Naskah dihapus dari Bank Soal.');
        }}
        onImportExam={(imp) => {
          saveExamToBank(imp);
          setExams(loadSavedExams());
          setCurrentExam(imp);
          showToast('Naskah berhasil diimpor.');
        }}
        onImportExams={(importedList) => {
          if (!importedList || importedList.length === 0) return;
          const updated = saveMultipleExamsToBank(importedList);
          setExams(updated);
          setCurrentExam(importedList[0]);
          showToast(`Berhasil mengimpor ${importedList.length} naskah ke Bank Soal!`);
        }}
        onUpdateCurrentExam={(updatedExam, msg) => {
          handleUpdateExam(updatedExam);
          showToast(msg);
        }}
        kopConfig={kopConfig}
      />

      <PrintPdfModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        exam={currentExam}
        activeTab={activeTab}
        onSwitchTab={setActiveTab}
      />

      <AiValidateExamModal
        isOpen={isValidateModalOpen}
        onClose={() => setIsValidateModalOpen(false)}
        exam={currentExam}
        onUpdateExam={handleUpdateExam}
        onOpenCustomEditAi={(target, presetInstruction) => {
          setAuditEditTarget(target);
          setAuditEditInstruction(presetInstruction || '');
        }}
      />

      <AiEditQuestionModal
        isOpen={Boolean(auditEditTarget)}
        onClose={() => {
          setAuditEditTarget(null);
          setAuditEditInstruction('');
        }}
        target={auditEditTarget}
        exam={currentExam}
        initialInstruction={auditEditInstruction}
        onApplyRevised={handleApplyAuditQuestionRevision}
      />

      {isReviseExamOpen && <AiReviseExamModal exam={currentExam} onClose={() => setIsReviseExamOpen(false)}
        onSave={(source, revised, mode) => {
          if (examRevisionFingerprint(currentExam) !== examRevisionFingerprint(source)) throw new Error('Naskah acuan berubah. Buka ulang Rombak Soal.');
          const saved = saveExamRevision(source, revised, mode);
          setExams(loadSavedExams()); setCurrentExam(saved); setActiveTab('naskah');
          showToast(mode === 'copy' ? 'Hasil rombak AI disimpan sebagai naskah baru.' : 'Revisi diterapkan. Naskah asli tersedia sebagai cadangan di Bank Soal.');
        }} />}

      <AiGatewaySettingsModal
        isOpen={isAiGatewaySettingsOpen}
        onClose={() => setIsAiGatewaySettingsOpen(false)}
        onSave={setAiGatewayConfig}
      />
      {!isDesktopApp&&!aiGatewayConfig&&!aiWelcomeDismissed&&<aside className="no-print fixed bottom-4 right-4 z-40 max-w-sm rounded-xl border border-blue-200 bg-white p-4 shadow-lg"><h2 className="font-bold">Mulai menggunakan AI</h2><p className="my-2 text-sm">Belum ada profil AI aktif. Siapkan API key sendiri untuk fitur AI; fitur non-AI tetap dapat digunakan.</p><div className="flex flex-wrap gap-2 text-sm"><button className="rounded bg-blue-700 px-3 py-2 text-white" onClick={()=>setIsAiGatewaySettingsOpen(true)}>Atur AI</button><button className="rounded border px-3 py-2" onClick={()=>setIsAiHelpOpen(true)}>Lihat panduan</button><button className="px-2" onClick={()=>setAiWelcomeDismissed(true)}>Nanti</button></div></aside>}
      {isAiHelpOpen&&<AiHelp onClose={()=>setIsAiHelpOpen(false)} onSetup={()=>{setIsAiHelpOpen(false);setIsAiGatewaySettingsOpen(true);}}/>}
      {!isDesktopApp&&identity&&isAccountsOpen&&<AccountsModal identity={identity} onClose={()=>setIsAccountsOpen(false)} onSignedOut={()=>{notifyAccountChanged();window.location.reload();}}/>}
    </div>
  );
}
