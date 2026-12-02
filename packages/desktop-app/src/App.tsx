import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Cpu, FolderSimple, GitDiff, Monitor, Moon, Pulse, Question, SquaresFour, Sun, X } from "@phosphor-icons/react";
import { AppearancePopover } from "./AppearancePopover";
import { CommandPalette } from "./CommandPalette";
import { MAIN_MODULES, type CommandAction } from "./command-data";
import { docsApiFrom, type DocsDestination } from "./docs-data";
import { DocsCenterPage } from "./DocsCenterPage";
import { HelpUpdatePopover } from "./HelpUpdatePopover";
import { hasOpenDialog } from "./overlay";
import { getThemeMode, setThemeMode, subscribeTheme } from "./theme";
import { ImportsPage } from "./ImportsPage";
import { AssetsPage } from "./AssetsPage";
import { ZhiShuMark } from "./BrandIcons";
import { APP_COPY } from "./copy";
import { recommendedRuleSelection, selectableProjectTargets, toggleRuleInstallOption } from "./rule-selection";
import { EvolutionPage } from "./EvolutionPage";
import { OverviewPage } from "./OverviewPage";
import { PreviewDialog } from "./PreviewDialog";
import { ProjectsWorkbench } from "./ProjectsWorkbench";
import { ToolsPage } from "./ToolsAndSourcesPages";
import {
  formatErrorMessage,
  type ActiveView,
  type DesktopApi,
  type PlatformChoice,
  type Preview,
  type ProjectStatus,
  type RegisteredProject,
  type RuleMode,
  type SoftwareUpdateState,
  type UpdateCheck,
} from "./types";

export function App() {
  const [view, setView] = useState<ActiveView>("overview");
  const previousBusinessView = useRef<ActiveView>("overview");
  const [docSlug, setDocSlug] = useState<string>();
  const [initialAssetTab, setInitialAssetTab] = useState<"plugins" | "skills" | "mcp">("plugins");
  const [guideRequest, setGuideRequest] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const themeMode = useSyncExternalStore(subscribeTheme, getThemeMode);
  const docsApi = useMemo(() => docsApiFrom(window.zhishu), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const closeAppearance = useCallback(() => setAppearanceOpen(false), []);
  const closeCommand = useCallback(() => setCommandOpen(false), []);
  const [initialAssetKey, setInitialAssetKey] = useState<string>();
  const [mode, setMode] = useState<RuleMode>("install");
  const [status, setStatus] = useState<ProjectStatus>();
  const [projects, setProjects] = useState<RegisteredProject[]>([]);
  const [selectedRulepacks, setSelectedRulepacks] = useState<string[]>(["common"]);
  const [selectedTargets, setSelectedTargets] = useState<PlatformChoice[]>(["codex"]);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheck>();
  const [preview, setPreview] = useState<Preview>();
  const [previewError, setPreviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const [subPageBusy, setSubPageBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [softwareState, setSoftwareState] = useState<SoftwareUpdateState>();
  const [softwareBusy, setSoftwareBusy] = useState(false);
  const [softwareToast, setSoftwareToast] = useState<{ tone: "error" | "info"; text: string }>();
  const [evolutionBadgeCount, setEvolutionBadgeCount] = useState(0);
  const unavailable = !window.zhishu;

  const inFlightRef = useRef(false);
  const userTouchedProjectsRef = useRef(false);
  const previewRef = useRef<Preview | undefined>(undefined);
  previewRef.current = preview;

  const effectiveSelectedRulepacks = selectedRulepacks;

  useEffect(() => {
    const desktop = window.zhishu;
    if (!desktop) return;
    let cancelled = false;
    const unsubscribe = desktop.onSoftwareUpdate((nextState) => {
      if (cancelled) return;
      setSoftwareState(nextState);
      if (nextState.phase !== "error") {
        setSoftwareToast((cur) => (cur?.tone === "error" ? undefined : cur));
      }
    });
    const unsubEvo = desktop.onEvolutionUpdated?.(() => {
      if (cancelled) return;
      void desktop
        .listImprovements()
        .then((listed) => {
          if (!cancelled) setEvolutionBadgeCount(listed.filter((item) => !["merged", "closed"].includes(item.status)).length);
        })
        .catch(() => {});
    });
    void desktop
      .getSoftwareUpdate()
      .then((nextState) => {
        if (!cancelled) setSoftwareState(nextState);
      })
      .catch(() => {
        // 启动阶段版本检测失败不阻塞本地项目与规则管理，状态推送会按需刷新。
      });
    void desktop
      .listProjects()
      .then((list) => {
        if (!cancelled && !userTouchedProjectsRef.current) setProjects(list);
      })
      .catch((problem) => {
        if (!cancelled) setError(formatErrorMessage(problem));
      });
    void desktop
      .listImprovements()
      .then((listed) => {
        if (!cancelled) setEvolutionBadgeCount(listed.filter((item) => !["merged", "closed"].includes(item.status)).length);
      })
      .catch(() => {
        // 收件箱初始化异常不阻塞项目管理主流程，切入规则进化页会完整报错。
      });
    return () => {
      cancelled = true;
      unsubscribe();
      unsubEvo?.();
    };
  }, []);

  useEffect(() => {
    if (!softwareToast) return;
    const timer = window.setTimeout(() => setSoftwareToast(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [softwareToast]);

  const handleSubPageBusyChange = useCallback((next: boolean) => {
    setSubPageBusy(next);
  }, []);

  function api(): DesktopApi {
    if (!window.zhishu) throw new Error("请在桌面应用中使用智枢");
    return window.zhishu;
  }

  async function run(action: () => Promise<void>, options: { previewModal?: boolean } = {}): Promise<void> {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    if (options.previewModal) {
      setPreviewError("");
    } else {
      setError("");
      setNotice("");
    }
    try {
      await action();
    } catch (problem) {
      const msg = formatErrorMessage(problem);
      if (options.previewModal) setPreviewError(msg);
      else setError(msg);
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  function clearPreview(): void {
    const hadPreview = Boolean(previewRef.current);
    setPreview(undefined);
    setPreviewError("");
    if (hadPreview && window.zhishu) {
      void window.zhishu.clearPreview().catch((problem) => setError(formatErrorMessage(problem)));
    }
  }

  function syncProjectViewState(selected: ProjectStatus): void {
    setStatus(selected);
    setMode(selected.installed ? "update" : "install");
    setSelectedTargets(selectableProjectTargets(selected.installed ? selected.targets : []));
    setSelectedRulepacks(
      selected.installed && selected.rulepacks.length > 0
        ? selected.rulepacks
        : recommendedRuleSelection(selected.recommendedRulepacks),
    );
    setUpdateCheck(undefined);
    setPreview(undefined);
    setPreviewError("");
  }

  function showProject(selected: ProjectStatus, openProjects = true): void {
    syncProjectViewState(selected);
    setNotice("");
    if (openProjects) setView("projects");
  }

  function refreshProjects(): void {
    void run(async () => {
      userTouchedProjectsRef.current = true;
      const list = await api().listProjects();
      setProjects(list);
      if (status) {
        const refreshed = list.find((item) => item.root === status.root);
        if (refreshed?.status) setStatus(refreshed.status);
      }
      setNotice("项目状态已刷新");
    });
  }

  function refreshCurrentProject(): void {
    if (!status) return;
    void run(async () => {
      userTouchedProjectsRef.current = true;
      const latest = await api().selectProject(status.root);
      syncProjectViewState(latest);
      setProjects(await api().listProjects());
      setNotice("已重新检测项目状态");
    });
  }

  function chooseProject(openRules = false): void {
    void run(async () => {
      const selected = await api().chooseProject();
      if (selected) {
        userTouchedProjectsRef.current = true;
        showProject(selected, openRules);
        setProjects(await api().listProjects());
      }
    });
  }

  function selectProject(root: string): void {
    void run(async () => {
      showProject(await api().selectProject(root), true);
    });
  }

  function forgetProject(root: string): void {
    void run(async () => {
      userTouchedProjectsRef.current = true;
      await api().forgetProject(root);
      if (status?.root === root) {
        setStatus(undefined);
        setPreview(undefined);
        setPreviewError("");
        setUpdateCheck(undefined);
      }
      setProjects(await api().listProjects());
      setNotice("已移出列表");
    });
  }

  function recoverProject(root?: string): void {
    void run(async () => {
      userTouchedProjectsRef.current = true;
      const result = await api().recoverProject(root);
      syncProjectViewState(result.status);
      setProjects(await api().listProjects());
      setNotice(result.recoveredPath ? `已恢复中断事务，原记录保留在 ${result.recoveredPath}` : "没有未完成事务");
    });
  }

  function toggleRulepack(packId: string): void {
    setSelectedRulepacks((current) => toggleRuleInstallOption(current, packId));
    setUpdateCheck(undefined);
    setError("");
    setNotice("");
  }

  function applyRecommendation(): void {
    if (!status) return;
    setSelectedRulepacks(recommendedRuleSelection(status.recommendedRulepacks));
    setError("");
    setNotice("已套用检测推荐规则包");
  }

  function toggleTarget(target: PlatformChoice): void {
    setSelectedTargets((current) =>
      current.includes(target) ? current.filter((item) => item !== target) : [...current, target],
    );
    setUpdateCheck(undefined);
    setError("");
    setNotice("");
  }

  function checkForUpdate(): void {
    void run(async () => {
      if (!status) throw new Error("请先选择项目文件夹");
      const result = await api().checkUpdate(selectedTargets, effectiveSelectedRulepacks);
      setUpdateCheck(result);
      setNotice(
        result.rulepacksChanged
          ? "规则包配置已变更，可查看变更"
          : result.targetsChanged
            ? "适用工具已变更，可查看变更"
            : result.available
              ? `发现可更新版本 ${result.latestVersion}`
              : "已是最新版本",
      );
    });
  }

  function openPreview(): void {
    void run(async () => {
      if (!status) throw new Error("请先选择项目文件夹");
      setPreviewError("");
      if (mode === "install") {
        setPreview(
          await api().previewInstall({
            rulepacks: effectiveSelectedRulepacks,
            targets: selectedTargets,
            source: { type: "github" },
          }),
        );
      } else if (mode === "update") {
        setPreview(await api().previewUpdate());
      } else {
        setPreview(await api().previewUninstall());
      }
    });
  }

  function openRepairPreview(): void {
    const previewRepair = window.zhishu?.previewRepair;
    if (!previewRepair || !status) return;
    void run(async () => {
      setPreviewError("");
      const useCustomRequest = status.issues.some((i) => i.code === "invalid-config");
      const request = useCustomRequest
        ? {
            rulepacks: effectiveSelectedRulepacks.length > 0 ? effectiveSelectedRulepacks : ["common"],
            targets: selectedTargets.length > 0 ? selectedTargets : (["codex"] as PlatformChoice[]),
            source: { type: "github" as const },
          }
        : undefined;
      setPreview(await previewRepair(request));
    });
  }

  function openForceUninstallPreview(): void {
    const previewForceUninstall = window.zhishu?.previewForceUninstall;
    if (!previewForceUninstall || !status) return;
    void run(async () => {
      setPreviewError("");
      setPreview(await previewForceUninstall());
    });
  }

  function applyPreview(): void {
    if (!preview) return;
    const currentKind = preview.kind;
    void run(
      async () => {
        userTouchedProjectsRef.current = true;
        let result: ProjectStatus;
        try {
          if (currentKind === "install") result = await api().applyInstall();
          else if (currentKind === "update") result = await api().applyUpdate();
          else if (currentKind === "repair" && api().applyRepair) result = await api().applyRepair!();
          else if (currentKind === "force-uninstall" && api().applyForceUninstall) {
            result = await api().applyForceUninstall!();
          } else {
            result = await api().applyUninstall();
          }
        } catch (applyErr) {
          if (currentKind === "update") setUpdateCheck(undefined);
          throw applyErr;
        }
        syncProjectViewState(result);
        setProjects(await api().listProjects());
        const verb =
          currentKind === "install"
            ? "安装完成"
            : currentKind === "update"
              ? "更新完成"
              : currentKind === "repair"
                ? "覆盖修复完成"
                : currentKind === "force-uninstall"
                  ? "强制卸载完成"
                  : "卸载完成";
        setNotice(verb);
        if (!result.valid && result.installed) {
          setError(result.issues.map((item) => item.message).join("；"));
        }
      },
      { previewModal: true },
    );
  }

  const softwareInFlight = useRef(false);
  function softwareAction(checkOnly = false): void {
    const desktop = window.zhishu;
    if (!desktop || softwareInFlight.current) return;
    softwareInFlight.current = true;
    setSoftwareBusy(true);
    setSoftwareToast(undefined);
    void (async () => {
      try {
        if (!checkOnly && softwareState?.phase === "manual") return await desktop.openSoftwareDownload();
        if (!checkOnly && softwareState?.phase === "ready") {
          const next = await desktop.installSoftwareUpdate();
          if (next?.phase === "error") {
            setSoftwareToast({ tone: "error", text: next.message ?? "启动安装失败" });
          } else if (next?.phase === "ready" && next.installMode === "open-installer" && next.message) {
            setSoftwareToast({ tone: "info", text: next.message });
          }
          return;
        }
        if (!checkOnly && (
          softwareState?.phase === "available" ||
          (softwareState?.phase === "error" && softwareState.availableVersion && softwareState.installMode)
        )) {
          const next = await desktop.downloadSoftwareUpdate();
          if (next.phase === "error") {
            setSoftwareToast({ tone: "error", text: next.message ?? "下载软件更新失败" });
          }
          return;
        }
        const checked = await desktop.checkSoftwareUpdate();
        if (checked.phase === "error") {
          setSoftwareToast({ tone: "error", text: checked.message ?? "检查软件版本失败" });
        }
      } catch (problem) {
        setSoftwareToast({ tone: "error", text: formatErrorMessage(problem) });
      } finally {
        softwareInFlight.current = false;
        setSoftwareBusy(false);
      }
    })();
  }

  function cancelSoftwareDownload(): void {
    const desktop = window.zhishu;
    if (!desktop?.cancelSoftwareDownload) return;
    void desktop.cancelSoftwareDownload().catch((problem) => setSoftwareToast({ tone: "error", text: formatErrorMessage(problem) }));
  }

  function openBrowserSoftwareDownload(): void {
    const desktop = window.zhishu;
    if (!desktop) return;
    void desktop.openSoftwareDownload().catch((problem) => {
      setSoftwareToast({ tone: "error", text: formatErrorMessage(problem) });
    });
  }

  const navLocked = busy || subPageBusy;
  const hasSoftwareUpdate =
    softwareState?.phase === "available" ||
    softwareState?.phase === "manual" ||
    softwareState?.phase === "downloading" ||
    softwareState?.phase === "verifying" ||
    softwareState?.phase === "ready" ||
    softwareState?.phase === "installing" ||
    (softwareState?.phase === "error" && !!softwareState.availableVersion && !!softwareState.installMode);
  const softwareLabel =
    softwareState?.phase === "installing"
      ? "安装中…"
      : softwareState?.phase === "verifying"
        ? "校验中…"
        : softwareState?.phase === "downloading"
          ? `下载中 ${softwareState.percent ?? 0}%`
          : softwareState?.phase === "ready"
            ? softwareState.installMode === "open-installer"
              ? APP_COPY.actions.installUpdate
              : APP_COPY.actions.restartUpdate
            : softwareState?.phase === "error" && softwareState.availableVersion && softwareState.installMode
              ? APP_COPY.actions.retryUpdate
              : hasSoftwareUpdate
                ? APP_COPY.actions.downloadUpdate
                : softwareState?.phase === "checking"
                  ? "检查中…"
                  : APP_COPY.actions.checkSoftwareUpdate;

  function navigateTo(next: ActiveView): void {
    if (navLocked) return;
    clearPreview();
    setError("");
    setNotice("");
    if (next !== "assets") setInitialAssetKey(undefined);
    if (next === "docs" && view !== "docs") previousBusinessView.current = view;
    if (next !== "evolution") setGuideRequest(0);
    setHelpOpen(false);
    setAppearanceOpen(false);
    setView(next);
  }

  function openDocs(slug?: string): void {
    if (navLocked) return;
    if (slug) setDocSlug(slug);
    navigateTo("docs");
  }
  function openGuide(): void {
    if (navLocked) return;
    navigateTo("evolution");
    setGuideRequest((value) => value + 1);
  }
  function followDocDestination(destination: DocsDestination): void {
    if (navLocked) return;
    if (destination.assetTab) setInitialAssetTab(destination.assetTab);
    if (destination.guide) openGuide();
    else navigateTo(destination.view);
  }
  function executeCommand(action: CommandAction): void {
    if (navLocked) return;
    switch (action.kind) {
      case "view": navigateTo(action.view); break;
      case "project": selectProject(action.root); break;
      case "doc": openDocs(action.slug); break;
      case "theme": setThemeMode(action.mode); break;
      case "guide": openGuide(); break;
      case "check-update": setHelpOpen(true); softwareAction(true); break;
    }
  }
  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if (event.key.toLocaleLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.isComposing) return;
      event.preventDefault();
      if (navLocked || preview) return;
      if (commandOpen) { setCommandOpen(false); return; }
      if (hasOpenDialog()) return;
      setCommandOpen(true);
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [navLocked, preview, commandOpen]);

  useEffect(() => {
    if ((view !== "projects" && view !== "rules") || status || busy || !window.zhishu) return;
    const firstValid = projects.find((item) => !item.error);
    if (!firstValid) return;
    let cancelled = false;
    void window.zhishu
      .selectProject(firstValid.root)
      .then((selected) => {
        if (!cancelled) syncProjectViewState(selected);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [view, status, busy, projects]);

  const workspaceBlocked = helpOpen || appearanceOpen || commandOpen || Boolean(preview);

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="主导航">
        <div className="sidebar-brand" title="智枢 ZhiShu"><ZhiShuMark size={30} /><span className="sr-only">智枢</span></div>
        <nav className="sidebar-nav">
          {MAIN_MODULES.map((item) => {
            const Icon = { overview: Pulse, projects: FolderSimple, assets: SquaresFour, tools: Cpu, evolution: GitDiff }[item.view];
            const active = view === item.view || (item.view === "projects" && view === "rules") || (item.view === "assets" && view === "imports");
            return <button key={item.view} type="button" className={`sidebar-nav-item${active ? " active" : ""}`} aria-current={active ? "page" : undefined} disabled={navLocked} onClick={() => navigateTo(item.view)} title={item.label}>
              <Icon size={18} weight="regular" aria-hidden="true" /><span className="sidebar-nav-label">{item.label}</span>
              {item.view === "evolution" && evolutionBadgeCount > 0 && <span className="rail-badge" aria-label={`${evolutionBadgeCount} 项待处理`}>{evolutionBadgeCount > 99 ? "99+" : evolutionBadgeCount}</span>}
            </button>;
          })}
        </nav>
        <div className="sidebar-footer">
          <button type="button" className={`rail-action${helpOpen || view === "docs" ? " active" : ""}`} aria-label="帮助与文档" title="帮助与文档" aria-haspopup="dialog" aria-expanded={helpOpen} disabled={navLocked} onClick={() => { if (hasOpenDialog()) return; setHelpOpen(true); }}><Question size={18} weight="regular" /></button>
          <button type="button" className={`rail-action${appearanceOpen ? " active" : ""}`} aria-label="外观偏好" title="外观偏好" aria-haspopup="dialog" aria-expanded={appearanceOpen} disabled={navLocked} onClick={() => { if (hasOpenDialog()) return; setAppearanceOpen(true); }}>{themeMode === "system" ? <Monitor size={18} /> : themeMode === "light" ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button type="button" className="rail-version" aria-label={`软件版本 ${softwareState?.currentVersion ?? "未知"}${hasSoftwareUpdate ? "，有可用更新" : ""}`} aria-haspopup="dialog" aria-expanded={helpOpen} disabled={navLocked} onClick={() => { if (hasOpenDialog()) return; setHelpOpen(true); }}>v{softwareState?.currentVersion ?? "—"}{hasSoftwareUpdate && <span className="rail-update-dot" />}</button>
        </div>
      </aside>

      <main className="workspace" inert={workspaceBlocked}>
        {view === "overview" && (
          <OverviewPage
            api={window.zhishu}
            projects={projects}
            evolutionBadgeCount={evolutionBadgeCount}
            busy={busy}
            unavailable={unavailable}
            error={error}
            notice={notice}
            onRefreshProjects={refreshProjects}
            onAddProject={() => chooseProject(true)}
            onSelectProject={selectProject}
            onRecoverProject={(root) => recoverProject(root)}
            onOpenCommandPalette={() => {
              if (!hasOpenDialog()) setCommandOpen(true);
            }}
            onNavigateProjects={() => navigateTo("projects")}
            onNavigateAssets={(tab) => {
              if (tab) setInitialAssetTab(tab);
              navigateTo("assets");
            }}
            onNavigateTools={() => navigateTo("tools")}
            onNavigateEvolution={() => navigateTo("evolution")}
            onOpenDocs={(slug) => openDocs(slug)}
          />
        )}
        {view === "docs" && <DocsCenterPage api={docsApi} initialSlug={docSlug} onSlugChange={setDocSlug} onReturn={() => navigateTo(previousBusinessView.current)} onNavigate={followDocDestination} />}
        {(view === "projects" || view === "rules") && (
          <ProjectsWorkbench
            projects={projects}
            status={status}
            mode={mode}
            selectedRulepacks={effectiveSelectedRulepacks}
            selectedTargets={selectedTargets}
            updateCheck={updateCheck}
            busy={busy}
            unavailable={unavailable}
            error={error}
            notice={notice}
            onRefreshProjects={refreshProjects}
            onRefreshProject={refreshCurrentProject}
            onAddProject={() => chooseProject(true)}
            onSelectProject={selectProject}
            onForgetProject={forgetProject}
            onChangeMode={(nextMode) => {
              setMode(nextMode);
              clearPreview();
              setError("");
              setNotice("");
            }}
            onToggleRulepack={toggleRulepack}
            onApplyRecommendation={applyRecommendation}
            onToggleTarget={toggleTarget}
            onRecover={(root) => recoverProject(root ?? status?.root)}
            onCheckUpdate={checkForUpdate}
            onOpenPreview={openPreview}
            onPreviewRepair={openRepairPreview}
            onPreviewForceUninstall={openForceUninstallPreview}
            onOpenDocs={(slug) => openDocs(slug)}
          />
        )}

        {view === "assets" && <AssetsPage api={window.zhishu} initialTab={initialAssetTab} initialAssetKey={initialAssetKey} onOpenImports={() => navigateTo("imports")} onOpenDocs={(slug) => openDocs(slug)} onOpenTools={() => navigateTo("tools")} onBusyChange={handleSubPageBusyChange} />}
        {view === "imports" && <ImportsPage api={window.zhishu} onBack={() => navigateTo("assets")} onInstall={(key) => { setInitialAssetKey(key); navigateTo("assets"); }} onBusyChange={handleSubPageBusyChange} />}

        {view === "tools" && (
          <ToolsPage
            api={window.zhishu}
            onOpenAssets={(tab) => {
              if (tab) setInitialAssetTab(tab);
              navigateTo("assets");
            }}
            onBusyChange={handleSubPageBusyChange}
          />
        )}

        {view === "evolution" && (
          <EvolutionPage
            api={window.zhishu}
            guideRequest={guideRequest}
            onBadgeCountChange={setEvolutionBadgeCount}
            onOpenProjects={() => navigateTo("projects")}
            onOpenAssets={() => {
              setInitialAssetTab("plugins");
              navigateTo("assets");
            }}
            onBusyChange={handleSubPageBusyChange}
          />
        )}
      </main>

      {helpOpen && <HelpUpdatePopover api={docsApi} softwareState={softwareState} softwareBusy={softwareBusy} softwareLabel={softwareLabel} hasSoftwareUpdate={Boolean(hasSoftwareUpdate)} softwareError={softwareToast?.tone === "error" ? softwareToast.text : undefined} unavailable={unavailable} onAction={() => softwareAction()} onCheck={() => softwareAction(true)} onCancelDownload={cancelSoftwareDownload} onBrowserDownload={openBrowserSoftwareDownload} onDocs={() => openDocs()} onGuide={openGuide} onClose={closeHelp} />}
      {appearanceOpen && <AppearancePopover mode={themeMode} onChange={setThemeMode} onClose={closeAppearance} />}
      {commandOpen && <CommandPalette projects={projects} api={docsApi} onClose={closeCommand} onExecute={executeCommand} />}

      {preview && (
        <PreviewDialog
          key={`${preview.kind}:${preview.root}`}
          preview={preview}
          busy={busy}
          error={previewError}
          onClose={() => {
            if (!busy) clearPreview();
          }}
          onApply={applyPreview}
        />
      )}

      {softwareToast && (
        <div
          className={`software-toast${softwareToast.tone === "info" ? " is-info" : ""}`}
          role={softwareToast.tone === "error" ? "alert" : "status"}
        >
          <span className="software-toast-text">{softwareToast.text}</span>
          <button
            type="button"
            className="software-toast-close"
            aria-label="关闭提示"
            onClick={() => setSoftwareToast(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
