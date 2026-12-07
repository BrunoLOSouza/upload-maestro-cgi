import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AppConfig,
  Aviso,
  CiaData,
  FlightRow,
  GitHubCredentials,
  MonthlyMatch,
  MonthlyReport,
  RowDuplicateInfo,
  SelectedService,
  ServiceReview,
  ServicoDef,
  SlaConfig,
  Supervisor
} from './models/maestro.models';
import { GithubService } from './services/github.service';
import { SlaService } from './services/sla.service';
import { DuplicateService } from './services/duplicate.service';
import { ExcelService } from './services/excel.service';
import { MonthlyReportService } from './services/monthly-report.service';
import { MonthlyReportStorageService } from './services/monthly-report-storage.service';
import { ApacSelectComponent } from './components/apac-select/apac-select.component';
import { SettingsModalComponent } from './components/settings-modal/settings-modal.component';
import { ServiceReviewDialogComponent } from './components/service-review-dialog/service-review-dialog.component';

export interface FilteredRowItem {
  row: FlightRow;
  index: number;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ApacSelectComponent,
    SettingsModalComponent,
    ServiceReviewDialogComponent
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css', './monthly-report.css', './service-scope.css']
})
export class AppComponent implements OnInit, OnDestroy {
  // ── ESTADO DA APLICAÇÃO ──
  public isLoading = true;
  public loadingText = 'INICIALIZANDO CGI FLIGHT DISPATCH...';
  public isDark = true;
  public statusDotClass = 'status-dot loading';
  public statusText = 'Conectando ao sistema...';
  public avisosText = '';

  // ── RELÓGIO OPERACIONAL AO VIVO ──
  public liveClock = '--:--:--';
  public liveDate = '---';
  private clockInterval: any = null;

  // ── BANCO EM MEMÓRIA ──
  public config: AppConfig | null = null;
  public colaboradores: string[] = [];
  public supervisores: Supervisor[] = [];
  public servicos: ServicoDef[] = [];
  public cias: Record<string, CiaData> = {};
  public slaProgramado: SlaConfig | null = null;
  public slaManual: SlaConfig | null = null;

  // ── COLUNAS EXCEL ──
  public fixedCols: string[] = [];
  public svcCols: string[] = [];
  public allCols: string[] = [];
  public slaCols: string[] = [];
  public contractualCols: string[] = [];
  private uploadCols: string[] = [];

  // ── FORMULÁRIO (SIDEBAR) ──
  public selCiaId = '';
  public currentCiaData: {
    unidade: string;
    rotas: any[];
    _isOndemand: boolean;
  } | null = null;

  public availableSupervisores: Supervisor[] = [];
  public selSupervisorName = '';
  public autoSetorText = '—';

  public isBaseAtendInput = false;
  public availableBases: string[] = [];
  public selBaseVal = '';
  public inputBaseAtendVal = '';
  public errBaseAtend = false;

  public inputNumberVal = '';
  public errNumber = false;

  public isBaseDestInput = false;
  public availableDestinos: string[] = [];
  public selBaseDestVal = '';
  public inputBaseDestVal = '';
  public errBaseDest = false;

  public availableClassifs: Array<{ value: string; text: string }> = [];
  public selClassifVal = '';

  public tituloCalculado = 'Preencha os campos acima...';
  public isTituloEmpty = true;

  public inputDataVal = '';
  public inputHoraVal = '';

  public selectedServices: SelectedService[] = [];

  // ── PREVIEW & FILTROS ──
  public rows: FlightRow[] = [];
  public duplicates: RowDuplicateInfo[] = [];
  public searchTerm = '';
  public activeFilter: 'all' | 'partidas' | 'chegadas' | 'alertas' = 'all';

  // ── MODAIS & TOAST ──
  public isModalClearOpen = false;
  public serviceReview: ServiceReview | null = null;
  public isReportModalOpen = false;
  public isImportingReport = false;
  public reportError = '';
  public monthlyReport: MonthlyReport | null = null;
  public isRestoringReport = true;
  public reportIsSaved = false;
  public reportStorageWarning = '';
  public isSettingsModalOpen = false;
  public githubCreds: GitHubCredentials = { user: '', repo: '', token: '' };

  public toastMsg = '';
  public toastType = '';
  public isToastShow = false;
  private toastTimer: any = null;

  constructor(
    private githubService: GithubService,
    private slaService: SlaService,
    private duplicateService: DuplicateService,
    private excelService: ExcelService,
    public monthlyReportService: MonthlyReportService,
    private monthlyReportStorage: MonthlyReportStorageService
  ) {}

  public ngOnInit(): void {
    this.startClock();
    this.githubCreds = this.githubService.getCredentials();
    this.loadAllData().then(() => this.restoreMonthlyReport());
  }

  public ngOnDestroy(): void {
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
    }
  }

  // ── RELÓGIO OPERACIONAL ──
  private startClock(): void {
    const update = () => {
      const now = new Date();
      this.liveClock = now.toLocaleTimeString('pt-BR', { hour12: false });
      this.liveDate = now.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'short'
      }).toUpperCase();
    };
    update();
    this.clockInterval = setInterval(update, 1000);
  }

  // ── KPIS & MÉTRICAS EXECUTIVAS ──
  public get totalVoos(): number {
    return this.rows.length;
  }

  public get totalServicosAlocados(): number {
    let count = 0;
    this.rows.forEach(r => {
      this.getActiveServiceCols(r).forEach(() => count++);
    });
    return count;
  }

  public get totalHorasEstimadas(): string {
    let totalMinutos = 0;
    this.rows.forEach(r => {
      this.getActiveServiceCols(r).forEach(col => {
        const contratual = r['_contratual_' + col];
        if (typeof contratual === 'number') {
          totalMinutos += Math.abs(contratual);
        } else {
          totalMinutos += 180; // default médio
        }
      });
    });
    const horas = Math.floor(totalMinutos / 60);
    const min = totalMinutos % 60;
    return `${horas}h ${min > 0 ? min + 'm' : ''}`;
  }

  public get totalAlertasDuplicidade(): number {
    return this.duplicates.filter(d => d.hasAny).length;
  }

  // ── CARREGAMENTO DE DADOS ──
  public async loadAllData(): Promise<void> {
    this.isLoading = true;
    this.statusDotClass = 'status-dot loading';
    this.statusText = 'Carregando malha operacional...';

    try {
      const [
        config,
        colaboradores,
        supervisores,
        servicos,
        avisos,
        colunas,
        slaProgramado,
        slaManual
      ] = await Promise.all([
        this.githubService.fetchJson<AppConfig>('config.json'),
        this.githubService.fetchJson<string[]>('colaboradores.json'),
        this.githubService.fetchJson<Supervisor[]>('supervisores.json'),
        this.githubService.fetchJson<ServicoDef[]>('servicos.json'),
        this.githubService.fetchJson<Aviso[]>('avisos.json').catch(() => []),
        this.githubService.fetchJson<{ fixed_cols: string[]; upload_cols?: string[]; sla_cols?: string[] }>('colunas.json'),
        this.githubService.fetchJson<SlaConfig>('sla_malha_programada.json').catch(() => null),
        this.githubService.fetchJson<SlaConfig>('sla_malha_manual.json').catch(() => null)
      ]);

      this.config = config;
      this.colaboradores = colaboradores || [];
      this.supervisores = supervisores || [];
      this.servicos = servicos || [];
      this.slaProgramado = slaProgramado;
      this.slaManual = slaManual;
      this.fixedCols = colunas.fixed_cols || [];
      this.uploadCols = colunas.upload_cols || [];
      this.contractualCols = colunas.sla_cols || [];

      // Carregar rotas das CIAs
      const allArquivos = [...new Set(config.unidades.flatMap(u => u.arquivos))];
      const results = await Promise.all(
        allArquivos.map(a =>
          this.githubService
            .fetchJson<CiaData>(a)
            .then(d => ({ a, d }))
            .catch(() => ({ a, d: { rotas: [] } as CiaData }))
        )
      );

      this.cias = {};
      results.forEach(({ a, d }) => {
        this.cias[a] = d;
      });

      this.buildCols();
      this.buildAvisos(avisos);

      this.statusDotClass = 'status-dot';
      this.statusText = 'CGI DISPATCH PRONTO · OPERAÇÃO NORMAL';
      this.isLoading = false;
      this.showToast('✓ Base operacional CGI carregada com sucesso', 'success');
    } catch (err: any) {
      this.isLoading = false;
      this.statusDotClass = 'status-dot error';
      this.statusText = 'Erro ao inicializar base de dados';
      this.showToast(`⚠ Erro ao carregar dados: ${err.message}`, 'error');
    }
  }

  private buildCols(): void {
    this.svcCols = [];
    this.servicos.forEach(s => {
      this.svcCols.push(s.label);
      if (s.responsible_column) this.svcCols.push(s.responsible_column);
    });
    this.allCols = this.uploadCols.length ? this.uploadCols : [...this.fixedCols, ...this.svcCols];
    this.slaCols = this.contractualCols.length ? this.contractualCols : ['TÍTULO', ...this.servicos.map(s => s.label)];
  }

  private buildAvisos(avisos: Aviso[]): void {
    if (avisos && avisos.length > 0) {
      this.avisosText = avisos
        .map(a => {
          const txt = a.texto || a.text || String(a);
          const d = a.data || a.date || '';
          return d ? `✈ ${txt} [${d}]` : `✈ ${txt}`;
        })
        .join('      ·      ');
    } else {
      this.avisosText = '✈ SISTEMA CGI DISPATCH · PRONTO PARA IMPORTAÇÃO NO MAESTRO';
    }
  }

  // ── SELEÇÃO EM CASCATA ──
  public onCiaChange(): void {
    this.resetFrom('cia');
    this.availableSupervisores = [];
    this.currentCiaData = null;
    if (!this.selCiaId || !this.config) return;

    const unidadeCfg = this.config.unidades.find(u => u.id === this.selCiaId);
    if (!unidadeCfg) return;

    const todasRotas = unidadeCfg.arquivos.flatMap(arq => {
      const d = this.cias[arq];
      return d ? (d.rotas || []).map(r => ({ ...r, _destino_tipo: d.destino_tipo })) : [];
    });

    this.currentCiaData = {
      unidade: unidadeCfg.label,
      rotas: todasRotas,
      _isOndemand: unidadeCfg.id === 'ondemand'
    };

    // Supervisores
    this.updateBaseSupervisors();

    if (unidadeCfg.id === 'ondemand') {
      this.isBaseAtendInput = true;
      this.inputBaseAtendVal = '';
      this.isBaseDestInput = true;
      this.inputBaseDestVal = '';

      const ciaFile = unidadeCfg.arquivos[0];
      const ciaObj = this.cias[ciaFile];
      const subs = ciaObj?.subtipos || [];
      this.availableClassifs = subs.map(s => ({
        value: s.classificacao,
        text: s.label
      }));
    } else {
      this.isBaseAtendInput = false;
      this.inputBaseAtendVal = '';
      this.availableBases = [...new Set(todasRotas.map(r => r.base_atend))].sort();
    }

    this.updateTitulo();
  }

  public onSupervisorChange(): void {
    const entry = this.selectedSupervisorLink;
    if (!entry) this.selSupervisorName = '';
    this.autoSetorText = entry?.setor || '—';
    this.updateTitulo();
  }

  private updateBaseSupervisors(): void {
    this.selSupervisorName = '';
    this.autoSetorText = '—';
    const base = this.isBaseAtendInput ? this.inputBaseAtendVal.trim() : this.selBaseVal;
    const names = new Set(this.currentCiaData?.rotas.filter(route => route.base_atend === base)
      .map(route => route.responsavel).filter(Boolean));
    this.availableSupervisores = this.supervisores.filter(supervisor => names.has(supervisor.responsavel) &&
      supervisor.unidades.some(link => link.unidade === this.currentCiaData?.unidade && !!link.setor));
    if (this.availableSupervisores.length === 1) {
      this.selSupervisorName = this.availableSupervisores[0].responsavel;
      this.onSupervisorChange();
    }
  }

  public get supervisorHint(): string {
    if (!this.selCiaId || !this.selBaseVal) return 'Selecione a unidade de gestão e a base primeiro.';
    if (this.availableSupervisores.length) return 'Responsável vinculado à unidade e à base na planilha.';
    const names = [...new Set(this.currentCiaData?.rotas.filter(route => route.base_atend === this.selBaseVal)
      .map(route => route.responsavel_origem).filter(Boolean))].join(', ');
    return `${names || 'Responsável da base'}: falta confirmar o cadastro ou o setor desta unidade na BASE. Lançamento bloqueado.`;
  }

  private get selectedSupervisorLink() {
    const unit = this.config?.unidades.find(u => u.id === this.selCiaId);
    if (!unit || unit.label !== this.currentCiaData?.unidade) return undefined;
    const base = this.isBaseAtendInput ? this.inputBaseAtendVal.trim() : this.selBaseVal;
    const routes = base ? this.currentCiaData.rotas.filter(route =>
      route.base_atend === base && route.responsavel === this.selSupervisorName) : [];
    if (!routes.length) return undefined;
    const link = this.supervisores.find(s => s.responsavel === this.selSupervisorName)
      ?.unidades.find(u => u.unidade === unit.label && !!u.setor);
    // O setor da consulta pode variar por base; sem ele, vale o setor do vínculo na BASE.
    const routeSetor = routes.find(route => route.setor)?.setor;
    return link && routeSetor ? {...link, setor: routeSetor} : link;
  }

  public onBaseChange(): void {
    this.resetFrom('base');
    this.updateBaseSupervisors();
    if (!this.selBaseVal || !this.currentCiaData) return;

    const rotasFiltradas = this.currentCiaData.rotas.filter(r => r.base_atend === this.selBaseVal);
    const tipoDestino = rotasFiltradas.every(r => r._destino_tipo === 'select') ? 'select' : 'input';

    if (tipoDestino === 'select') {
      this.isBaseDestInput = false;
      this.availableDestinos = [
        ...new Set(rotasFiltradas.map(r => r.base_dest).filter(Boolean))
      ].sort() as string[];
    } else {
      this.isBaseDestInput = true;
      this.inputBaseDestVal = '';
    }

    this.updateTitulo();
  }

  public onInputBaseAtend(): void {
    let val = this.inputBaseAtendVal.toUpperCase().replace(/[^A-Z\-]/g, '');
    if (val.length > 7) val = val.slice(0, 7);
    this.inputBaseAtendVal = val;
    this.updateBaseSupervisors();
    this.errBaseAtend = !/^[A-Z]{3}(-[A-Z]{3})?$/.test(val) && val.length > 0;
    this.updateTitulo();
  }

  public onInputNumber(): void {
    let val = this.inputNumberVal.toUpperCase().replace(/[^A-Z0-9\-]/g, '');
    this.inputNumberVal = val;
    this.errNumber = !/^[A-Z0-9][A-Z0-9\-]*$/.test(val) && val.length > 0;
    this.updateTitulo();
  }

  public onBaseDestChange(): void {
    const base = this.isBaseAtendInput ? this.inputBaseAtendVal.trim() : this.selBaseVal;
    const dest = this.selBaseDestVal;
    this.resetFrom('destino');

    if (!dest || !this.currentCiaData) return;
    if (this.currentCiaData._isOndemand) {
      this.updateTitulo();
      return;
    }

    const classifs = [
      ...new Set(
        this.currentCiaData.rotas
          .filter(r => r.base_atend === base && r.base_dest === dest)
          .map(r => r.classificacao)
      )
    ].sort();

    this.availableClassifs = classifs.map(c => ({ value: c, text: c }));
    this.highlightMatchingClassifs(dest);
    this.updateTitulo();
  }

  public onInputBaseDest(): void {
    let val = this.inputBaseDestVal.toUpperCase().replace(/[^A-Z\-]/g, '');
    if (val.length > 7) val = val.slice(0, 7);
    this.inputBaseDestVal = val;
    const valid = /^[A-Z]{3}(-[A-Z]{3})?$/.test(val) || val.length === 0;
    this.errBaseDest = !valid && val.length > 0;

    if (valid && val.length >= 3 && this.currentCiaData && !this.currentCiaData._isOndemand) {
      const base = this.isBaseAtendInput ? this.inputBaseAtendVal.trim() : this.selBaseVal;
      const classifs = [
        ...new Set(
          this.currentCiaData.rotas
            .filter(r => r.base_atend === base)
            .map(r => r.classificacao)
        )
      ].sort();
      this.availableClassifs = classifs.map(c => ({ value: c, text: c }));
      this.highlightMatchingClassifs(val);
    }

    this.updateTitulo();
  }

  public onClassifChange(): void {
    this.serviceReview = null;
    this.recalculateAllServicesSla();
    this.updateTitulo();
  }

  private highlightMatchingClassifs(dest: string): void {
    if (!dest || dest.length < 3 || !this.currentCiaData) return;
    const destUpper = dest.toUpperCase();
    const matched = new Set(
      this.currentCiaData.rotas
        .filter(r => {
          const bd = (r.base_dest || '').toUpperCase();
          return bd === destUpper || bd.includes(destUpper) || destUpper.includes(bd.replace('-', ''));
        })
        .map(r => r.classificacao)
    );

    this.availableClassifs.forEach(opt => {
      let rawText = opt.text.startsWith('🟡 ') ? opt.text.slice(3) : opt.text;
      if (matched.has(opt.value)) {
        opt.text = '🟡 ' + rawText;
      } else {
        opt.text = rawText;
      }
    });
  }

  // ── SERVIÇOS ──
  public get availableServices(): ServicoDef[] {
    const ctx = this.getCurrentRouteContext();
    return this.serviceCatalog.filter(service => this.slaService.resolveSla(
      this.slaManual, this.slaProgramado, ctx.unidadeKey, ctx.base, ctx.dest, ctx.classif, service.label
    ).origem !== 'ausente');
  }

  public get serviceCatalog(): ServicoDef[] {
    const ctx = this.getCurrentRouteContext();
    return ctx.base && ctx.classif ? this.servicos.filter(service => service.label !== 'TPS 3' ||
      (this.slaService.isTps3Scope(ctx.unidadeKey, ctx.base, ctx.classif) &&
        this.slaService.isBeforeNoon(this.inputHoraVal))) : [];
  }

  public get isReferenceTimeValid(): boolean {
    return this.slaService.isFiveMinuteTime(this.inputHoraVal);
  }

  public get tps3TimeNotice(): string {
    const ctx = this.getCurrentRouteContext();
    if (!this.slaService.isTps3Scope(ctx.unidadeKey, ctx.base, ctx.classif)) return '';
    return this.slaService.isBeforeNoon(this.inputHoraVal)
      ? 'TPS 3: 240 minutos fixos para voos internacionais antes das 12:00.'
      : 'TPS 3 previsto somente para voos antes das 12:00; a partir das 12:00 não é exigido.';
  }

  public get exportSchemaIssues(): string[] {
    return this.servicos.filter(service => this.rows.some(row =>
      typeof row[service.label] === 'number') &&
      (!this.allCols.includes(service.label) || !service.responsible_column ||
        !this.allCols.includes(service.responsible_column))).map(service => service.label);
  }

  public onReferenceTimeChange(): void {
    this.serviceReview = null;
    if (!this.isReferenceTimeValid) return;
    const allowed = new Set(this.serviceCatalog.map(service => service.label));
    const removed = this.selectedServices.some(service => service.label === 'TPS 3' && !allowed.has(service.label));
    this.selectedServices = this.selectedServices.filter(service => service.label !== 'TPS 3' || allowed.has(service.label));
    if (removed) this.showToast('TPS 3 removido da escala: não é previsto para este horário. Os demais postos foram mantidos.', 'info');
  }

  public get extraServices(): ServicoDef[] {
    const standard = new Set(this.availableServices.map(service => service.label));
    return this.serviceCatalog.filter(service => !standard.has(service.label));
  }

  public get canAddStandardService(): boolean {
    return this.selectedServices.filter(service => !service.extra).length < this.availableServices.length;
  }

  public get canAddExtraService(): boolean {
    return this.selectedServices.filter(service => service.extra).length < this.extraServices.length;
  }

  public isServiceAllowed(service: SelectedService): boolean {
    const pool = service.extra ? this.extraServices : this.availableServices;
    return pool.some(def => def.label === service.label);
  }

  public serviceOptions(current: SelectedService): ServicoDef[] {
    const pool = current.extra ? this.extraServices : this.availableServices;
    return pool.filter(service => service.label === current.label ||
      !this.selectedServices.some(selected => selected.label === service.label));
  }

  public addExtraServicoItem(): void {
    if (this.canAddExtraService) this.addServicoItem('', '', false, true);
  }

  public addServicoItem(label = '', apac = '', locked = false, extra = false): void {
    const ctx = this.getCurrentRouteContext();
    const slaRes = this.slaService.resolveSla(
      this.slaManual,
      this.slaProgramado,
      ctx.unidadeKey,
      ctx.base,
      ctx.dest,
      ctx.classif,
      label
    );

    this.selectedServices.push({
      extra: extra || (!!label && slaRes.origem === 'ausente'),
      label,
      apac,
      slaUpload: label ? slaRes.sla_upload : 0,
      slaContratual: label ? slaRes.sla_contratual : 0,
      legend: label ? slaRes.legend : 'Selecione o serviço',
      manualInput: !!label && !!slaRes.manual_input,
      manualMinutes: null,
      manualNote: slaRes.origem === 'ausente' ? 'Sem SLA nesta linha da planilha.' : slaRes.observation,
      locked
    });
  }

  public onServiceSelectChange(svc: SelectedService): void {
    if (!svc.label) {
      svc.slaUpload = 0;
      svc.slaContratual = 0;
      svc.legend = 'Selecione o serviço';
      svc.manualInput = false;
      svc.manualMinutes = null;
      return;
    }

    const ctx = this.getCurrentRouteContext();
    const res = this.slaService.resolveSla(
      this.slaManual,
      this.slaProgramado,
      ctx.unidadeKey,
      ctx.base,
      ctx.dest,
      ctx.classif,
      svc.label
    );
    svc.slaUpload = res.sla_upload;
    svc.slaContratual = res.sla_contratual;
    svc.legend = res.legend;
    svc.manualInput = !!res.manual_input;
    svc.manualMinutes = null;
    svc.manualNote = res.origem === 'ausente' ? 'Sem SLA nesta linha da planilha.' : res.observation;
  }

  public recalculateAllServicesSla(): void {
    const ctx = this.getCurrentRouteContext();
    const standard = new Set(this.availableServices.map(service => service.label));
    // Changing the operation must not silently turn a standard post into an extra.
    this.selectedServices = this.selectedServices.filter(s => s.extra || !s.label || standard.has(s.label));
    this.selectedServices.forEach(s => {
      if (s.label) {
        s.extra = !standard.has(s.label);
        const res = this.slaService.resolveSla(
          this.slaManual,
          this.slaProgramado,
          ctx.unidadeKey,
          ctx.base,
          ctx.dest,
          ctx.classif,
          s.label
        );
        s.slaUpload = res.sla_upload;
        s.slaContratual = res.sla_contratual;
        s.legend = res.legend;
        s.manualInput = !!res.manual_input;
        s.manualMinutes = null;
        s.manualNote = res.origem === 'ausente' ? 'Sem SLA nesta linha da planilha.' : res.observation;
      }
    });
  }

  public removeServicoItem(index: number): void {
    this.selectedServices.splice(index, 1);
  }

  public updateManualSla(svc: SelectedService, value: number | null = svc.manualMinutes ?? null): void {
    const ctx = this.getCurrentRouteContext();
    if (svc.label === 'TPS 3' && this.slaService.isTps3Scope(ctx.unidadeKey, ctx.base, ctx.classif)) return;
    svc.manualMinutes = value;
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      svc.slaContratual = 0;
      svc.slaUpload = 0;
      return;
    }
    svc.slaContratual = Math.abs(value);
    svc.slaUpload = value;
    svc.legend = `${this.slaService.buildSlaLegend(value, Math.abs(value))} · valor manual. ${svc.manualNote || ''}`;
  }

  // ── TÍTULO & VALIDAÇÃO ──
  public getCurrentRouteContext(): {
    unidadeKey: string;
    base: string;
    dest: string;
    classif: string;
  } {
    const unidade = this.currentCiaData
      ? this.currentCiaData._isOndemand
        ? 'Administração'
        : this.currentCiaData.unidade
      : '';
    const base = this.isBaseAtendInput ? this.inputBaseAtendVal.trim() : this.selBaseVal;
    const dest = this.isBaseDestInput ? this.inputBaseDestVal.trim() : this.selBaseDestVal;
    const classif = this.selClassifVal;
    return { unidadeKey: unidade.trim().toUpperCase(), base, dest, classif };
  }

  public updateTitulo(): void {
    const ctx = this.getCurrentRouteContext();
    const number = this.inputNumberVal.trim();
    if (!ctx.base || !ctx.dest || !ctx.classif) {
      this.tituloCalculado = 'Preencha os campos da rota acima...';
      this.isTituloEmpty = true;
    } else {
      const num = number || 'XXXXX';
      this.tituloCalculado = `${ctx.base}_${num}_${ctx.dest}_${ctx.classif}`;
      this.isTituloEmpty = false;
    }
  }

  public get isAddRowValid(): boolean {
    const ctx = this.getCurrentRouteContext();
    const number = this.inputNumberVal.trim();
    const numberValid = number.length > 0 && /^[A-Z0-9][A-Z0-9\-]*$/.test(number);
    const basePattern = /^[A-Z]{3}(-[A-Z]{3})?$/;
    const destValid = basePattern.test(ctx.dest);
    const baseValid = basePattern.test(ctx.base);
    const servicesValid = this.selectedServices.length > 0 && this.selectedServices.every(
      service => this.isServiceAllowed(service) &&
        (service.label !== 'TPS 3' || (service.slaUpload === -240 && service.slaContratual === 240 && !service.manualInput)) &&
        this.colaboradores.includes(service.apac) &&
        (!service.manualInput || (typeof service.manualMinutes === 'number' &&
          Number.isInteger(service.manualMinutes)))
    );
    const uniqueServices = new Set(this.selectedServices.map(service => service.label)).size ===
      this.selectedServices.length;
    const routeValid = !!this.currentCiaData?.rotas.some(
      route => route.base_atend === ctx.base && route.classificacao === ctx.classif &&
        (!route.base_dest || route.base_dest === ctx.dest)
    );

    return !!(
      this.selCiaId &&
      routeValid &&
      baseValid &&
      numberValid &&
      destValid &&
      ctx.classif &&
      this.selectedSupervisorLink &&
      this.autoSetorText === this.selectedSupervisorLink.setor &&
      this.inputDataVal &&
      this.isReferenceTimeValid &&
      servicesValid &&
      uniqueServices
    );
  }

  public get addRowHint(): string {
    if (!this.selCiaId) return 'Selecione a unidade de gestão.';
    const ctx = this.getCurrentRouteContext();
    if (!ctx.base || !ctx.dest || !ctx.classif || !this.inputNumberVal) return 'Complete a rota, o número do voo e a classificação.';
    if (!this.inputDataVal || !this.inputHoraVal) return 'Informe a data e o horário de referência.';
    if (!this.isReferenceTimeValid) return 'Informe um horário em intervalos de 5 minutos, como 10:00 ou 10:05, sem segundos.';
    if (!this.selectedSupervisorLink) return 'Selecione um responsável vinculado à unidade.';
    if (!this.selectedServices.length) return 'Adicione pelo menos um posto à escala.';
    for (const service of this.selectedServices) {
      if (!service.label) return 'Selecione o posto de cada item da escala.';
      if (!this.isServiceAllowed(service)) return 'Selecione um posto previsto na planilha ou inclua-o na área de serviços extras.';
      if (!this.colaboradores.includes(service.apac)) return 'Selecione um APAC da lista para cada posto.';
      if (service.manualInput && !Number.isInteger(service.manualMinutes))
        return `Informe o SLA manual de ${service.label} em minutos inteiros, com o sinal desejado.`;
    }
    return this.isAddRowValid ? 'Escala validada para adicionar.' : 'Confira os campos da rota e os postos repetidos.';
  }

  // ── ADICIONAR VOO AO PREVIEW ──
  public async addRow(): Promise<void> {
    if (!this.isAddRowValid || !this.config || !this.currentCiaData) return;
    const review = this.buildServiceReview();
    if (review.additional.length || review.missing.length) {
      this.serviceReview = review;
      return;
    }
    this.serviceReview = null;
    await this.appendValidatedRow();
  }

  private buildServiceReview(): ServiceReview {
    const expected = this.availableServices.map(service => service.label);
    const selected = this.selectedServices.map(service => service.label);
    return {
      additional: selected.filter(name => !expected.includes(name)),
      missing: expected.filter(name => !selected.includes(name)),
      signature: JSON.stringify([
        this.getCurrentRouteContext(), this.selCiaId, this.inputNumberVal,
        this.inputDataVal, this.inputHoraVal, this.selSupervisorName, this.autoSetorText,
        this.selectedServices, expected
      ])
    };
  }

  public cancelServiceReview(): void {
    this.serviceReview = null;
  }

  public async confirmServiceReview(): Promise<void> {
    const pending = this.serviceReview;
    if (!pending) return;
    this.serviceReview = null;
    if (!this.isAddRowValid || pending.signature !== this.buildServiceReview().signature) {
      this.showToast('Os dados do voo mudaram. Confira o formulário e clique novamente em Adicionar Voo ao Despacho.', 'info');
      return;
    }
    await this.appendValidatedRow();
  }

  private async appendValidatedRow(): Promise<void> {
    if (!this.isAddRowValid || !this.config || !this.currentCiaData) return;

    const unidade = this.currentCiaData._isOndemand
      ? 'Administração'
      : this.currentCiaData.unidade;
    const supervisor = this.selSupervisorName;
    const setor = this.autoSetorText === '—' ? '' : this.autoSetorText;
    const ctx = this.getCurrentRouteContext();
    const number = this.inputNumberVal.trim();
    const titulo = `${ctx.base}_${number}_${ctx.dest}_${ctx.classif}`;
    const dataBR = this.excelService.formatDateBR(this.inputDataVal);
    const horaAMPM = this.excelService.formatHoraAMPM(this.inputHoraVal);

    // Carregar índice histórico

    const row: FlightRow = {
      EMPRESA: this.config.campos_fixos.EMPRESA,
      'UNIDADE DE GESTÃO': unidade,
      EXECUTOR: this.config.campos_fixos.EXECUTOR,
      'SETOR RESPONSÁVEL': setor,
      RESPONSÁVEL: supervisor,
      'CATEGORIA ': this.config.campos_fixos.CATEGORIA,
      PRIORIDADE: this.config.campos_fixos.PRIORIDADE,
      TÍTULO: titulo,
      DESCRIÇÃO: titulo,
      DISCIPLINA: this.config.campos_fixos.DISCIPLINA,
      'GRUPO DE SERVIÇO': this.config.campos_fixos.GRUPO_SERVICO,
      SERVIÇO: this.config.campos_fixos.SERVICO,
      SITE: '',
      'SLA DATA': dataBR,
      'SLA HORA': horaAMPM,
      _dataISO: this.inputDataVal,
      _horaISO: this.inputHoraVal,
      _unidadeKey: unidade.trim().toUpperCase(),
      _baseAtend: ctx.base,
      _baseDest: ctx.dest,
      _classif: ctx.classif,
      _ciaId: this.selCiaId
    };

    // Preenche colunas de serviço
    this.svcCols.forEach(col => {
      row[col] = '';
    });

    this.selectedServices.forEach(s => {
      if (s.label && row.hasOwnProperty(s.label)) {
        row[s.label] = s.slaUpload;
        row['Responsavel ' + s.label] = s.apac;
        const responsibleColumn = this.servicos.find(def => def.label === s.label)?.responsible_column;
        if (responsibleColumn) row[responsibleColumn] = s.apac;
        row['_contratual_' + s.label] = s.slaContratual;
      }
    });

    this.rows.push(row);
    this.recomputeDuplicates();
    this.showToast(`✈ Voo ${number} (${ctx.base} → ${ctx.dest}) adicionado!`, 'success');
    this.resetForNext();
  }

  public recomputeDuplicates(): void {
    this.duplicates = this.duplicateService.computeDuplicates(
      this.rows,
      this.svcCols,
      {}
    );
    if (this.monthlyReport) this.rows.forEach((row, index) => this.getActiveServiceCols(row).forEach(service => {
      const matches = this.monthlyReportService.match(this.monthlyReport!, row, service);
      if (!matches.length) return;
      const detail = this.duplicates[index].services[service] || {external: false, sessionWith: []};
      detail.reportMatches = matches;
      detail.external = matches.some(match => match.level !== 'cancelada');
      this.duplicates[index].services[service] = detail;
      if (detail.external) this.duplicates[index].hasAny = true;
    }));
  }

  public getActiveServiceCols(row: FlightRow): string[] {
    return this.svcCols.filter(
      c => !c.startsWith('Responsavel') && row[c] !== '' && row[c] !== undefined
    );
  }

  public isRowDup(i: number): boolean {
    return !!(this.duplicates[i] && this.duplicates[i].hasAny);
  }

  public isServiceDup(i: number, col: string): boolean {
    const detail = this.duplicates[i]?.services[col];
    return !!detail && (detail.external || detail.sessionWith.length > 0);
  }

  public async importMonthlyReport(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || this.isImportingReport || this.isRestoringReport) return;
    this.isImportingReport = true;
    this.reportError = '';
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('O limite para este teste local é 25 MB.');
      const buffer = await file.arrayBuffer();
      const report = this.monthlyReportService.parse(buffer, file.name, this.servicos);
      try {
        await this.monthlyReportStorage.save({ version: 1, filename: file.name, importedAt: report.importedAt, buffer });
        this.reportIsSaved = true;
        this.reportStorageWarning = '';
      } catch {
        this.reportIsSaved = false;
        this.reportStorageWarning = 'Não foi possível salvar no navegador. Este relatório é temporário; ao reabrir, a versão salva anterior pode ser restaurada. Importe novamente ou libere espaço.';
      }
      this.monthlyReport = report;
      this.recomputeDuplicates();
      this.showToast(`${report.records.length} registros importados. Os voos do lote foram reavaliados.`, 'success');
    } catch (error: any) {
      this.reportError = error.message || 'Não foi possível ler o relatório. O anterior foi preservado.';
    } finally { this.isImportingReport = false; input.value = ''; }
  }

  public async removeMonthlyReport(): Promise<void> {
    if (this.isImportingReport || this.isRestoringReport) return;
    this.isImportingReport = true;
    try {
      await this.monthlyReportStorage.clear();
      this.monthlyReport = null;
      this.reportIsSaved = false;
      this.reportError = '';
      this.reportStorageWarning = '';
      this.recomputeDuplicates();
    } catch {
      this.reportError = 'Não foi possível remover a cópia salva. O relatório foi mantido; tente novamente.';
    } finally { this.isImportingReport = false; }
  }

  private async restoreMonthlyReport(): Promise<void> {
    try {
      if (!this.config) return;
      const saved = await this.monthlyReportStorage.load();
      if (!saved) return;
      if (saved.version !== 1 || !(saved.buffer instanceof ArrayBuffer) || !saved.filename || !Number.isFinite(Date.parse(saved.importedAt)))
        throw new Error('Cópia salva inválida.');
      const report = this.monthlyReportService.parse(saved.buffer, saved.filename, this.servicos);
      report.importedAt = saved.importedAt;
      this.monthlyReport = report;
      this.reportIsSaved = true;
      this.recomputeDuplicates();
    } catch {
      this.reportStorageWarning = 'Não foi possível restaurar o relatório salvo. Importe o arquivo mensal novamente; a duplicidade externa ainda não foi verificada.';
    } finally { this.isRestoringReport = false; }
  }

  public get reportNeedsUpdate(): boolean {
    if (!this.monthlyReport) return false;
    const now = new Date();
    const day = this.monthlyReportService.parseDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} 00:00`);
    return day !== null && (day > this.monthlyReport.to || day + 1439 < this.monthlyReport.from);
  }

  public reportMatches(index: number, service: string): MonthlyMatch[] {
    return this.duplicates[index]?.services[service]?.reportMatches || [];
  }

  public reportCoverage(row: FlightRow): string {
    if (!this.monthlyReport) return 'Duplicidade externa não verificada: importe o relatório mensal.';
    const intervals = this.getActiveServiceCols(row).map(service => this.monthlyReportService.interval(row, service));
    if (intervals.some(interval => !interval || interval.end < this.monthlyReport!.from || interval.start > this.monthlyReport!.to))
      return 'Há postos fora do período do relatório. A ausência de alerta não confirma ausência de cadastro.';
    return 'Conferido somente contra o relatório importado. Registros posteriores à exportação não estão incluídos.';
  }

  public getServiceTip(i: number, col: string): string | null {
    const sd = this.duplicates[i]?.services?.[col];
    return sd ? this.duplicateService.buildTooltip(sd) : null;
  }

  // ── INICIAIS DO COLABORADOR ──
  public getInitials(name: string): string {
    if (!name) return '??';
    const parts = name.trim().split(/\s+/).filter(p => p.length > 2);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // ── PARSER DE ROTA ──
  public isArrival(row: FlightRow): boolean {
    const dest = String(row._baseDest || '').toUpperCase();
    const classif = String(row._classif || '').toUpperCase();
    return dest.includes('-') || classif.includes('CHEGADA');
  }

  public getFlightNumber(row: FlightRow): string {
    const t = row['TÍTULO'] || '';
    const parts = t.split('_');
    return parts.length > 1 ? parts[1] : '---';
  }

  public getRowTitle(row: FlightRow): string {
    return row['TÍTULO'] || '';
  }

  // ── FILTROS & BUSCA ──
  public trackFlightRow(_index: number, item: FilteredRowItem): FlightRow {
    // filteredRows creates wrappers on each clock tick; preserve the card DOM and native details state.
    return item.row;
  }

  public get filteredRows(): FilteredRowItem[] {
    const q = this.searchTerm.trim().toLowerCase();
    return this.rows
      .map((row, index) => ({ row, index }))
      .filter(item => {
        // Filtro por tipo
        if (this.activeFilter === 'partidas' && this.isArrival(item.row)) return false;
        if (this.activeFilter === 'chegadas' && !this.isArrival(item.row)) return false;
        if (this.activeFilter === 'alertas' && !this.isRowDup(item.index)) return false;

        // Filtro por busca
        if (!q) return true;
        const searchStr = `${item.row.TÍTULO} ${item.row['RESPONSÁVEL']} ${item.row['UNIDADE DE GESTÃO']} ${item.row._baseAtend} ${item.row._baseDest}`.toLowerCase();
        if (searchStr.includes(q)) return true;

        // Busca nos colaboradores
        return this.getActiveServiceCols(item.row).some(col => {
          const resp = (item.row['Responsavel ' + col] || '').toLowerCase();
          return resp.includes(q) || col.toLowerCase().includes(q);
        });
      });
  }

  // ── CLONAR / DUPLICAR VOO PARA ACELERAR DIGITAÇÃO ──
  public cloneRow(index: number): void {
    const row = this.rows[index];
    if (!row) return;

    this.inputDataVal = row._dataISO || '';
    this.inputHoraVal = row._horaISO || '';

    this.selectedServices = [];
    this.svcCols.forEach(col => {
      if (!col.startsWith('Responsavel') && row[col] !== undefined && row[col] !== '') {
        const resp = row['Responsavel ' + col] || '';
        this.addServicoItem(col, resp, false);
        const restored = this.selectedServices[this.selectedServices.length - 1];
        if (restored.manualInput) {
          restored.manualMinutes = Number(row[col]);
          this.updateManualSla(restored);
        }
      }
    });

    this.showToast(`⎘ Dados do voo copiados para o formulário!`, 'info');
  }

  // ── COPIAR TÍTULO ──
  public copyTitle(title: string, event: MouseEvent): void {
    event.stopPropagation();
    navigator.clipboard.writeText(title);
    this.showToast(`Copiado: ${title}`, 'success');
  }

  // ── RESET ──
  public resetFrom(level: 'cia' | 'base' | 'destino'): void {
    this.serviceReview = null;
    if (level === 'cia') {
      this.selSupervisorName = '';
      this.autoSetorText = '—';
      this.availableBases = [];
      this.selBaseVal = '';
      this.inputBaseAtendVal = '';
      this.inputNumberVal = '';
      this.availableDestinos = [];
      this.selBaseDestVal = '';
      this.inputBaseDestVal = '';
      this.availableClassifs = [];
      this.selClassifVal = '';
      this.selectedServices = [];
    } else if (level === 'base') {
      this.inputNumberVal = '';
      this.availableDestinos = [];
      this.selBaseDestVal = '';
      this.inputBaseDestVal = '';
      this.availableClassifs = [];
      this.selClassifVal = '';
      this.selectedServices = [];
    } else if (level === 'destino') {
      if (!this.currentCiaData?._isOndemand) {
        this.availableClassifs = [];
        this.selClassifVal = '';
      }
      this.selectedServices = [];
    }
    this.updateTitulo();
  }

  public resetForNext(): void {
    this.serviceReview = null;
    this.availableSupervisores = [];
    this.selSupervisorName = '';
    this.autoSetorText = '—';
    if (this.currentCiaData?._isOndemand) {
      this.inputBaseAtendVal = '';
    } else {
      this.selBaseVal = '';
    }
    this.inputNumberVal = '';
    this.isBaseDestInput = false;
    this.selBaseDestVal = '';
    this.inputBaseDestVal = '';
    this.availableClassifs = [];
    this.selClassifVal = '';
    this.inputDataVal = '';
    this.inputHoraVal = '';
    this.selectedServices = [];
    this.updateTitulo();
  }

  // ── EDIÇÃO & EXCLUSÃO ──
  public editRow(index: number): void {
    const row = this.rows[index];
    if (!row) return;

    const titulo = row.TÍTULO || '';
    const parts = titulo.split('_');
    if (parts.length < 4) {
      this.showToast('Não foi possível restaurar esta linha', 'error');
      return;
    }

    const base = parts[0];
    const number = parts[1];
    const dest = parts[2];
    const classif = parts.slice(3).join('_');

    const unidadeCfg = row._ciaId
      ? this.config?.unidades.find(u => u.id === row._ciaId)
      : this.config?.unidades.find(u => u.label === row['UNIDADE DE GESTÃO']);

    if (!unidadeCfg) {
      this.showToast('CIA não encontrada para edição', 'error');
      return;
    }

    this.rows.splice(index, 1);
    this.recomputeDuplicates();

    this.selCiaId = unidadeCfg.id;
    this.onCiaChange();

    setTimeout(() => {
      this.selSupervisorName = row['RESPONSÁVEL'] || '';
      this.onSupervisorChange();

      if (this.isBaseAtendInput) {
        this.inputBaseAtendVal = base;
        this.onInputBaseAtend();
      } else {
        this.selBaseVal = base;
        this.onBaseChange();
      }

      setTimeout(() => {
        this.inputNumberVal = number;
        this.onInputNumber();

        if (this.isBaseDestInput) {
          this.inputBaseDestVal = dest;
          this.onInputBaseDest();
        } else {
          this.selBaseDestVal = dest;
          this.onBaseDestChange();
        }

        setTimeout(() => {
          this.selClassifVal = classif;
          this.onClassifChange();

          this.inputDataVal = row._dataISO || '';
          this.inputHoraVal = row._horaISO || '';

          this.selectedServices = [];
          this.svcCols.forEach(col => {
            if (!col.startsWith('Responsavel') && row[col] !== undefined && row[col] !== '') {
              const resp = row['Responsavel ' + col] || '';
              this.addServicoItem(col, resp, false);
        const restored = this.selectedServices[this.selectedServices.length - 1];
        if (restored.manualInput) {
          restored.manualMinutes = Number(row[col]);
          this.updateManualSla(restored);
        }
            }
          });

          this.updateTitulo();
          this.showToast(`✎ Editando voo ${number}...`, 'info');
        }, 120);
      }, 120);
    }, 150);
  }

  public deleteRow(index: number): void {
    this.rows.splice(index, 1);
    this.recomputeDuplicates();
    this.showToast('Voo removido do lote', '');
  }

  public clearAll(): void {
    this.rows = [];
    this.recomputeDuplicates();
    this.isModalClearOpen = false;
    this.showToast('Lote de voos limpo com sucesso', '');
  }

  // ── EXPORTAÇÃO EXCEL ──
  public exportExcel(): void {
    if (this.exportSchemaIssues.length) {
      this.showToast(`Exportação pendente: falta confirmar as colunas de upload de ${this.exportSchemaIssues.join(', ')}.`, 'error');
      return;
    }
    try {
      const res = this.excelService.exportExcel(this.rows, this.allCols, this.slaCols);
      this.showToast(
        `✓ ${res.filename} gerado! ${res.rowsCount} voos prontos para carga no Maestro.`,
        'success'
      );
      this.rows = [];
      this.searchTerm = '';
      this.activeFilter = 'all';
      this.recomputeDuplicates();
    } catch (e: any) {
      this.showToast(`Erro ao exportar: ${e.message}`, 'error');
    }
  }

  // ── TEMA ──
  public toggleTheme(): void {
    this.isDark = !this.isDark;
    document.documentElement.setAttribute('data-theme', this.isDark ? 'dark' : 'light');
  }

  // ── CONFIGURAÇÕES GITHUB ──
  public openSettings(): void {
    this.githubCreds = this.githubService.getCredentials();
    this.isSettingsModalOpen = true;
  }

  public onSaveSettings(newCreds: GitHubCredentials): void {
    this.githubService.saveCredentials(newCreds);
    this.githubCreds = newCreds;
    this.isSettingsModalOpen = false;
    this.showToast('Configurações salvas! Atualizando base...', 'success');
    this.loadAllData();
  }

  public onResetSettings(): void {
    this.githubService.resetCredentials();
    this.githubCreds = this.githubService.getCredentials();
    this.isSettingsModalOpen = false;
    this.showToast('Configurações padrão restauradas.', '');
    this.loadAllData();
  }

  // ── TOAST ──
  public showToast(msg: string, type = ''): void {
    this.toastMsg = msg;
    this.toastType = type;
    this.isToastShow = true;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.isToastShow = false;
    }, 3500);
  }

  // ── ALERTA DE SAÍDA ──
  @HostListener('window:beforeunload', ['$event'])
  public onBeforeUnload(e: BeforeUnloadEvent): void {
    if (this.rows.length > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  }
}
