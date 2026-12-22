import { useState } from 'react';
import { FileText, Images, Layers, Settings2, Type } from 'lucide-react';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { FilmstripSidebar } from './components/FilmstripSidebar';
import { HeaderBar } from './components/HeaderBar';
import { PipelineProgressBar } from './components/PipelineProgressBar';
import { RightInspector } from './components/RightInspector';
import { ToastContainer } from './components/ToastContainer';
import { useStudioState } from './hooks/useStudioState';

type MobilePanel = 'canvas' | 'pages' | 'script' | 'style' | 'settings';

export function App() {
  const studio = useStudioState();
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>('canvas');
  const [mobileSheetTall, setMobileSheetTall] = useState(false);

  const isInspectorOpen =
    mobilePanel === 'script' || mobilePanel === 'style' || mobilePanel === 'settings';

  const toggleMobileInspector = (tab: 'script' | 'style' | 'settings') => {
    studio.setRightTab(tab);
    setMobilePanel((prev) => (prev === tab ? 'canvas' : tab));
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[#0F1117] text-[#F1F3F9]">
      <HeaderBar
        readingDirection={studio.settings.readingDirection}
        onChangeReadingDirection={(dir) => studio.updateSettings({ readingDirection: dir })}
        hasPages={studio.pages.length > 0}
        activePage={studio.activePage}
        hasApiKey={studio.hasApiKey}
        apiKeyCount={studio.apiKeyCount}
        canUndo={studio.canUndo}
        canRedo={studio.canRedo}
        progress={studio.progress}
        onUndo={studio.undo}
        onRedo={studio.redo}
        onRunDetectAll={() => studio.detectPages()}
        onRunCleanAll={() => studio.cleanPages()}
        onRunTranslateAll={() => studio.translatePages()}
        onRunAutoAll={() => studio.runAutoAll()}
        onOpenSettings={() => {
          studio.setRightTab('settings');
          setMobilePanel('settings');
        }}
        onExportPage={(fmt) => studio.handleExportCurrentPage(fmt)}
        onExportPagePsd={() => studio.handleExportCurrentPagePsd()}
        onExportZip={(fmt) => studio.handleExportZip(fmt)}
        onExportBatchPsdZip={() => studio.handleExportBatchPsdZip()}
        onExportPdf={() => studio.handleExportPdf()}
        onExportStitch={() => studio.handleExportStitch()}
      />

      <PipelineProgressBar progress={studio.progress} onCancel={studio.cancelPipeline} />

      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <div
          className={
            mobilePanel === 'pages'
              ? 'fixed inset-x-0 top-0 bottom-12 z-40 flex bg-[#181B24] lg:static lg:inset-auto lg:z-auto lg:h-full lg:shrink-0'
              : 'hidden lg:flex lg:h-full lg:shrink-0'
          }
        >
          <FilmstripSidebar
            pages={studio.pages}
            activePageId={studio.activePageId}
            autoSliceEnabled={studio.settings.autoSliceEnabled}
            sliceHeight={studio.settings.sliceHeight}
            isBusy={studio.progress.active}
            onSelectPage={studio.selectPage}
            onUploadFiles={studio.handleUploadFiles}
            onLoadSampleManga={studio.loadSampleManga}
            onLoadSampleManhwa={studio.loadSampleManhwa}
            onMovePage={studio.movePage}
            onDeletePage={studio.deletePage}
            onSlicePageManually={studio.slicePageManually}
            onRetryPage={studio.retryFailedPage}
            onToggleAutoSlice={(val) => studio.updateSettings({ autoSliceEnabled: val })}
            onCloseMobile={() => setMobilePanel('canvas')}
          />
        </div>

        <CanvasWorkspace
          page={studio.activePage}
          selectedBlockId={studio.selectedBlockId}
          layers={studio.layers}
          cleaningMode={studio.settings.cleaningMode}
          cleaningScope={studio.settings.cleaningScope}
          autoSliceEnabled={studio.settings.autoSliceEnabled}
          sliceHeight={studio.settings.sliceHeight}
          isBusy={studio.progress.active}
          onSelectBlock={studio.setSelectedBlockId}
          onChangeLayers={studio.updateLayers}
          onChangeCleaningMode={(mode) => studio.updateSettings({ cleaningMode: mode })}
          onChangeCleaningScope={(scope) => studio.updateSettings({ cleaningScope: scope })}
          onToggleAutoSlice={(val) => studio.updateSettings({ autoSliceEnabled: val })}
          onUploadFiles={studio.handleUploadFiles}
          onLoadSampleManga={studio.loadSampleManga}
          onLoadSampleManhwa={studio.loadSampleManhwa}
          onUpdateBlock={studio.updateBlock}
          onCommitHistorySnapshot={() => studio.commitHistorySnapshot()}
          onAddTextBlock={studio.addTextBlock}
          onDuplicateBlock={studio.duplicateBlock}
          onDeleteBlock={studio.deleteBlock}
          onDetectCurrentPage={() =>
            studio.activePage && studio.detectPages([studio.activePage.id])
          }
          onCleanCurrentPage={() =>
            studio.activePage && studio.cleanPages([studio.activePage.id])
          }
          onTranslateCurrentPage={() =>
            studio.activePage && studio.translatePages([studio.activePage.id])
          }
          onApplyHealingBrush={studio.applyHealingBrush}
        />

        {isInspectorOpen && (
          <div
            className="fixed inset-x-0 top-0 bottom-12 bg-black/40 z-30 lg:hidden"
            onClick={() => setMobilePanel('canvas')}
          />
        )}

        <div
          className={
            isInspectorOpen
              ? `fixed inset-x-0 bottom-12 z-40 flex flex-col rounded-t-2xl overflow-hidden shadow-[0_-12px_40px_rgba(0,0,0,0.65)] border-t border-[#363E57] ${
                  mobileSheetTall ? 'h-[82dvh]' : 'h-[56dvh]'
                } lg:static lg:inset-auto lg:h-full lg:rounded-none lg:border-t-0 lg:shadow-none lg:z-auto lg:shrink-0`
              : 'hidden lg:flex lg:h-full lg:shrink-0'
          }
        >
          <RightInspector
            activeTab={studio.rightTab}
            onChangeTab={(tab) => {
              studio.setRightTab(tab);
              if (mobilePanel !== 'canvas') setMobilePanel(tab);
            }}
            page={studio.activePage}
            selectedBlockId={studio.selectedBlockId}
            settings={studio.settings}
            hasServerKey={studio.hasServerKey}
            glossary={studio.glossary}
            onSelectBlock={studio.setSelectedBlockId}
            onUpdateBlock={studio.updateBlock}
            onUpdateBlockStyle={studio.updateBlockStyle}
            onApplyStyleToAll={studio.applyStyleToAllInPage}
            onAutoFitBlock={studio.autoFitBlock}
            onAutoFitAllInPage={studio.autoFitAllInPage}
            onDeleteBlock={studio.deleteBlock}
            onRecleanSingleBlock={studio.recleanSingleBlock}
            onUpdateSettings={studio.updateSettings}
            onAddGlossaryEntry={studio.addGlossaryEntry}
            onUpdateGlossaryEntry={studio.updateGlossaryEntry}
            onDeleteGlossaryEntry={studio.deleteGlossaryEntry}
            onCloseMobile={() => setMobilePanel('canvas')}
            mobileSheetTall={mobileSheetTall}
            onToggleMobileSheetTall={() => setMobileSheetTall((t) => !t)}
          />
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="lg:hidden h-12 shrink-0 bg-[#141720] border-t border-[#2A3042] grid grid-cols-5 z-50 pb-safe select-none">
        <button
          id="mobile-nav-canvas"
          onClick={() => setMobilePanel('canvas')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            mobilePanel === 'canvas' ? 'text-indigo-400' : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>แคนวาส</span>
        </button>

        <button
          id="mobile-nav-pages"
          onClick={() => setMobilePanel((p) => (p === 'pages' ? 'canvas' : 'pages'))}
          className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            mobilePanel === 'pages' ? 'text-indigo-400' : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <div className="relative">
            <Images className="w-4 h-4" />
            {studio.pages.length > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-indigo-600 text-white text-[8.5px] font-bold flex items-center justify-center">
                {studio.pages.length}
              </span>
            )}
          </div>
          <span>หน้า</span>
        </button>

        <button
          id="mobile-nav-script"
          onClick={() => toggleMobileInspector('script')}
          className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            mobilePanel === 'script' ? 'text-indigo-400' : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <div className="relative">
            <FileText className="w-4 h-4" />
            {(studio.activePage?.blocks.length ?? 0) > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-violet-600 text-white text-[8.5px] font-bold flex items-center justify-center">
                {studio.activePage?.blocks.length}
              </span>
            )}
          </div>
          <span>คำแปล</span>
        </button>

        <button
          id="mobile-nav-style"
          onClick={() => toggleMobileInspector('style')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            mobilePanel === 'style' ? 'text-indigo-400' : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <Type className="w-4 h-4" />
          <span>ฟอนต์</span>
        </button>

        <button
          id="mobile-nav-settings"
          onClick={() => toggleMobileInspector('settings')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            mobilePanel === 'settings' ? 'text-indigo-400' : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <Settings2 className="w-4 h-4" />
          <span>ตั้งค่า</span>
        </button>
      </nav>

      <ToastContainer
        toasts={studio.toasts}
        onDismiss={studio.dismissToast}
        onRetry={studio.retryFromToast}
      />
    </div>
  );
}

export default App;
