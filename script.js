// script.js - Dashboard de Transportes (VERSÃO COMPLETA COM VALORES NAS BARRAS)

// Plugin: desenha valores (data labels) diretamente nas barras, sem apagar o canvas
const ValueLabelsPlugin = {
    id: 'valueLabelsPlugin',
    afterDatasetsDraw(chart, args, pluginOptions) {
        const { ctx, chartArea } = chart;
        if (!chartArea) return;

        const canvasId = chart.canvas && chart.canvas.id ? chart.canvas.id : '';
        if (!['stackedNFChart', 'stackedUFChart'].includes(canvasId)) return;

        // Config padrão (auto-adapta por tamanho)
        const baseFont = Math.max(9, Math.min(14, Math.round((chart.width || 600) / 55)));
        const fontInside = `${pluginOptions?.fontWeight || 'bold'} ${baseFont}px Arial`;
        const fontTotal = `bold ${Math.max(baseFont, 11)}px Arial`;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Helpers
        const getBarCenter = (metaEl) => {
            if (!metaEl) return null;
            const pos = metaEl.tooltipPosition ? metaEl.tooltipPosition() : { x: metaEl.x, y: metaEl.y };
            return { x: pos.x, y: pos.y };
        };

        const datasets = chart.data.datasets || [];
        const labels = chart.data.labels || [];

        // Totais por índice
        const totals = labels.map((_, idx) => {
            return datasets.reduce((sum, ds) => sum + (Number(ds.data?.[idx]) || 0), 0);
        });

        // Desenhar valores dentro de cada segmento (para stacked)
        datasets.forEach((ds, dsIndex) => {
            const meta = chart.getDatasetMeta(dsIndex);
            if (!meta || meta.hidden) return;

            meta.data.forEach((el, idx) => {
                const val = Number(ds.data?.[idx]) || 0;
                if (!val) return;

                // Pegar dimensões aproximadas do retângulo para decidir se cabe texto
                const props = el.getProps ? el.getProps(['x', 'y', 'base', 'width', 'height'], true) : null;

                // Para barras verticais: el.y é o topo do segmento e el.base é a base do segmento
                let segTopY = null;
                let segBottomY = null;
                if (props && typeof props.y === 'number' && typeof props.base === 'number') {
                    segTopY = Math.min(props.y, props.base);
                    segBottomY = Math.max(props.y, props.base);
                } else if (typeof el.y === 'number' && typeof el.base === 'number') {
                    segTopY = Math.min(el.y, el.base);
                    segBottomY = Math.max(el.y, el.base);
                }

                const segHeight = (segTopY !== null && segBottomY !== null) ? (segBottomY - segTopY) : 0;

                // Só escreve se tiver altura suficiente
                const minHeightToDraw = canvasId === 'stackedUFChart' ? 12 : 14;
                if (segHeight && segHeight < minHeightToDraw) return;

                const center = getBarCenter(el);
                if (!center) return;

                ctx.font = fontInside;
                ctx.fillStyle = pluginOptions?.insideColor || '#ffffff';
                ctx.fillText(String(val), center.x, center.y);
            });
        });

        // Desenhar total acima da barra (por índice)
        // Pega o elemento do dataset "de cima" (último dataset) para posicionar o total
        const topMeta = chart.getDatasetMeta(datasets.length - 1);
        if (topMeta && topMeta.data) {
            topMeta.data.forEach((el, idx) => {
                const total = totals[idx] || 0;
                if (!total) return;

                // Coordenada do topo do stack
                const props = el.getProps ? el.getProps(['x', 'y'], true) : null;
                const x = props?.x ?? el.x;
                const yTop = props?.y ?? el.y;

                // Ajuste de margem superior (responsivo)
                const topPad = canvasId === 'stackedUFChart' ? Math.max(10, baseFont + 4) : Math.max(14, baseFont + 6);

                ctx.font = fontTotal;
                ctx.fillStyle = pluginOptions?.totalColor || '#2c3e50';

                // No NF (só 1 barra), também desenha "Total: X"
                if (canvasId === 'stackedNFChart') {
                    ctx.fillText(`Total: ${total}`, x, Math.max(chartArea.top + topPad, yTop - topPad));
                } else {
                    ctx.fillText(String(total), x, yTop - topPad);
                }
            });
        }

        ctx.restore();
    }
};

class TransportDashboard {
    constructor() {
        this.apiUrl = 'https://script.google.com/macros/s/AKfycby7AS95N0DGNe_ZRzVOGDkj0CGX00ZtSwLjdeqGTwZpPMxzLFjPmZ9IPKb4kUrzjxWQ/exec';
        this.allData = [];
        this.filteredData = [];
        this.currentPage = 1;
        this.rowsPerPage = 15;
        
        // Mapas e gráficos
        this.brazilMap = null;
        this.charts = {};
        this.mapData = {};
        
        // Estatísticas
        this.stats = {
            total: 0,
            onTime: 0,
            lateTime: 0,
            pendente: 0,
            onTimeRate: 0,
            estados: new Set()
        };
        
        // Filtros ativos
        this.activeFilters = {
            ufFilter: [],
            weekFilter: [],
            statusFilter: [],
            deliveryStatusFilter: '',
            searchFilter: ''
        };
        
        this.init();
    }
    
    async init() {
        console.log('🚀 Inicializando Dashboard de Transportes...');
        
        // Testar conexão primeiro
        await this.testApiConnection();
        
        // Carregar dados
        await this.loadData();
        
        // Configurar interface
        this.setupEventListeners();
        this.initializeCharts();
        this.renderMap();
        this.updateDashboard();
    }
    
    async testApiConnection() {
        console.log('🔍 Testando conexão com API...');
        
        try {
            const testResponse = await fetch(this.apiUrl, {
                method: 'GET',
                mode: 'cors',
                headers: {
                    'Accept': 'application/json'
                }
            });
            
            console.log('Status da conexão:', testResponse.status, testResponse.statusText);
            
            if (testResponse.ok) {
                const testText = await testResponse.text();
                console.log('Resposta recebida (primeiros 200 chars):', testText.substring(0, 200));
                return true;
            } else {
                console.error('❌ Erro na resposta HTTP:', testResponse.status);
                return false;
            }
        } catch (error) {
            console.error('❌ Erro ao conectar com API:', error.message);
            return false;
        }
    }
    
    async loadData() {
        console.log('📡 Buscando dados da API...');
        
        try {
            const response = await fetch(this.apiUrl, {
                method: 'GET',
                mode: 'cors',
                headers: {
                    'Accept': 'application/json'
                },
                cache: 'no-cache'
            });
            
            console.log('Status da resposta:', response.status, response.statusText);
            
            if (!response.ok) {
                throw new Error(`Erro HTTP: ${response.status} - ${response.statusText}`);
            }
            
            const responseText = await response.text();
            console.log('Resposta completa (primeiros 300 chars):', responseText.substring(0, 300));
            
            let rawData;
            try {
                rawData = JSON.parse(responseText);
            } catch (parseError) {
                console.error('❌ Erro ao parsear JSON:', parseError);
                throw new Error('Resposta não é JSON válido');
            }
            
            console.log('✅ Dados recebidos da API. Tipo:', typeof rawData);
            
            if (Array.isArray(rawData)) {
                console.log(`✅ ${rawData.length} registros recebidos`);
                this.processData(rawData);
            } else {
                console.log('Tipo de dado inesperado:', typeof rawData);
                throw new Error('Formato de dados não reconhecido');
            }
            
        } catch (error) {
            console.error('❌ Erro ao carregar dados:', error);
            console.log('⚠️ Usando dados de demonstração...');
            this.createDemoData();
        }
    }
    
    processData(rawData) {
        console.log('🔧 Processando dados da API...');
        
        if (!rawData || !Array.isArray(rawData)) {
            console.error('❌ Dados inválidos para processamento');
            this.createDemoData();
            return;
        }
        
        this.allData = rawData.map((item, index) => {
            // Extrair valores
            const ufEntrega = item['UF ENTREGA'] || '';
            const dataPrevisaoStr = item['DATA PREVISAO'] || '';
            const dataRealizacaoStr = item['DATA REALIZACAO'] || '';
            const statusJamef = item['STATUS JAMEF'] || '';
            const notaFiscal = item['NOTA FISCAL'] || '';
            const statusOriginal = item['STATUS'] || '';
            const semana = item['SEMANA'] || 0;
            
            // Parse das datas
            const parseDateString = (dateStr) => {
                if (!dateStr || dateStr.trim() === '') return null;
                try {
                    const date = new Date(dateStr);
                    if (!isNaN(date.getTime())) return date;
                    return null;
                } catch (e) {
                    console.warn(`Erro ao parsear data: ${dateStr}`, e);
                    return null;
                }
            };
            
            const dataPrevisao = parseDateString(dataPrevisaoStr);
            const dataRealizacao = parseDateString(dataRealizacaoStr);
            
            // Determinar status
            let statusCalculado = statusOriginal;
            
            if ((!statusCalculado || statusCalculado.trim() === '') && dataPrevisao && dataRealizacao) {
                const previsaoDateOnly = new Date(
                    dataPrevisao.getFullYear(),
                    dataPrevisao.getMonth(),
                    dataPrevisao.getDate()
                );
                
                const realizacaoDateOnly = new Date(
                    dataRealizacao.getFullYear(),
                    dataRealizacao.getMonth(),
                    dataRealizacao.getDate()
                );
                
                statusCalculado = realizacaoDateOnly <= previsaoDateOnly ? 'On time' : 'Late time';
            } else if (!statusCalculado || statusCalculado.trim() === '') {
                statusCalculado = 'Pendente';
            }
            
            // Calcular dias de diferença
            let tempoDias = null;
            if (dataPrevisao && dataRealizacao) {
                const diffMs = dataRealizacao.getTime() - dataPrevisao.getTime();
                tempoDias = Math.round(diffMs / (1000 * 60 * 60 * 24));
            }
            
            // Formatar datas para exibição
            const formatDateForDisplay = (date) => {
                if (!date) return '';
                return date.toLocaleDateString('pt-BR');
            };
            
            return {
                id: index + 1,
                ufEntrega: ufEntrega,
                dataPrevisao: dataPrevisaoStr,
                dataRealizacao: dataRealizacaoStr,
                dataPrevisaoDisplay: formatDateForDisplay(dataPrevisao),
                dataRealizacaoDisplay: formatDateForDisplay(dataRealizacao),
                statusJamef: statusJamef,
                notaFiscal: notaFiscal.toString(),
                status: statusCalculado,
                semana: Number(semana),
                tempoDias: tempoDias,
                _forecastDate: dataPrevisao,
                _realizationDate: dataRealizacao
            };
        });
        
        console.log(`✅ ${this.allData.length} registros processados`);
        
        // Popular filtros
        this.populateFilters();
        
        // Aplicar filtros iniciais
        this.applyFilters();
    }
    
    createDemoData() {
        console.log('📋 Criando dados de demonstração...');
        
        const estados = ['SP', 'RJ', 'MG', 'RS', 'PR', 'SC', 'BA', 'PE', 'CE', 'GO', 'DF', 'ES', 'MS', 'MT', 'AP', 'PA', 'AM', 'RO', 'AC', 'RR', 'TO', 'PI', 'MA', 'RN', 'PB', 'SE', 'AL'];
        const statusJamef = ['Entrega Realizada', 'Chegada na filial responsavel pela entrega', 'Em rota', 'Coletado'];
        
        this.allData = [];
        const baseDate = new Date();
        
        for (let i = 0; i < 200; i++) {
            const ufEntrega = estados[Math.floor(Math.random() * estados.length)];
            const semana = Math.floor(Math.random() * 52) + 1;
            
            const dataPrevisao = new Date(baseDate);
            dataPrevisao.setDate(dataPrevisao.getDate() + Math.floor(Math.random() * 60) - 30);
            
            let dataRealizacao = new Date(dataPrevisao);
            const atraso = Math.random() > 0.7 ? Math.floor(Math.random() * 5) + 1 : -Math.floor(Math.random() * 2);
            dataRealizacao.setDate(dataRealizacao.getDate() + atraso);
            
            const status = atraso > 0 ? 'Late time' : 'On time';
            
            this.allData.push({
                id: i + 1,
                ufEntrega: ufEntrega,
                dataPrevisao: dataPrevisao.toISOString(),
                dataRealizacao: dataRealizacao.toISOString(),
                dataPrevisaoDisplay: dataPrevisao.toLocaleDateString('pt-BR'),
                dataRealizacaoDisplay: dataRealizacao.toLocaleDateString('pt-BR'),
                statusJamef: statusJamef[Math.floor(Math.random() * statusJamef.length)],
                notaFiscal: `NF${10000 + i}`,
                status: status,
                semana: semana,
                tempoDias: atraso,
                _forecastDate: dataPrevisao,
                _realizationDate: dataRealizacao
            });
        }
        
        console.log(`✅ ${this.allData.length} registros de demonstração criados`);
        this.populateFilters();
        this.applyFilters();
    }
    
    populateFilters() {
        console.log('🎛️ Populando filtros...');
        
        // Popular filtro de UF
        const ufFilter = document.getElementById('ufFilter');
        if (ufFilter) {
            const ufSet = new Set();
            this.allData.forEach(item => {
                if (item.ufEntrega) ufSet.add(item.ufEntrega);
            });
            
            const sortedUfs = Array.from(ufSet).sort();
            while (ufFilter.options.length > 1) {
                ufFilter.remove(1);
            }
            
            sortedUfs.forEach(uf => {
                const option = document.createElement('option');
                option.value = uf;
                option.textContent = uf;
                ufFilter.appendChild(option);
            });
        }
        
        // Popular filtro de Semana
        const weekFilter = document.getElementById('weekFilter');
        if (weekFilter) {
            const weekSet = new Set();
            this.allData.forEach(item => {
                if (item.semana) weekSet.add(item.semana);
            });
            
            const sortedWeeks = Array.from(weekSet).sort((a, b) => a - b);
            while (weekFilter.options.length > 1) {
                weekFilter.remove(1);
            }
            
            sortedWeeks.forEach(week => {
                const option = document.createElement('option');
                option.value = week;
                option.textContent = `Semana ${week}`;
                weekFilter.appendChild(option);
            });
        }
        
        // Popular filtro de Status JAMEF
        const statusFilter = document.getElementById('statusFilter');
        if (statusFilter) {
            const statusSet = new Set();
            this.allData.forEach(item => {
                if (item.statusJamef) statusSet.add(item.statusJamef);
            });
            
            while (statusFilter.options.length > 1) {
                statusFilter.remove(1);
            }
            
            Array.from(statusSet).sort().forEach(status => {
                const option = document.createElement('option');
                option.value = status;
                option.textContent = status;
                statusFilter.appendChild(option);
            });
        }
    }
    
    setupEventListeners() {
        console.log('🔌 Configurando event listeners...');
        
        // Filtros
        document.getElementById('applyFilters').addEventListener('click', () => {
            this.applyFilters();
        });
        
        document.getElementById('resetFilters').addEventListener('click', () => {
            this.resetFilters();
        });
        
        document.getElementById('refreshData').addEventListener('click', () => {
            this.refreshData();
        });
        
        // Busca na tabela
        const searchInput = document.getElementById('tableSearch');
        if (searchInput) {
            searchInput.addEventListener('input', this.debounce(() => {
                this.applyFilters();
            }, 300));
        }
        
        // Paginação
        document.getElementById('prevPage').addEventListener('click', () => {
            this.prevPage();
        });
        
        document.getElementById('nextPage').addEventListener('click', () => {
            this.nextPage();
        });
        
        // Filtros dropdown
        document.getElementById('ufFilter').addEventListener('change', () => {
            this.updateActiveFilters();
        });
        
        document.getElementById('weekFilter').addEventListener('change', () => {
            this.updateActiveFilters();
        });
        
        document.getElementById('statusFilter').addEventListener('change', () => {
            this.updateActiveFilters();
        });
        
        document.getElementById('deliveryStatusFilter').addEventListener('change', () => {
            this.updateActiveFilters();
        });
        
        const topMetric = document.getElementById('topMetric');
        if (topMetric) {
            topMetric.addEventListener('change', () => {
                this.updateTopStatesChart();
            });
        }
    }
    
    updateActiveFilters() {
        // Atualizar objeto de filtros ativos
        const ufFilter = document.getElementById('ufFilter');
        const weekFilter = document.getElementById('weekFilter');
        const statusFilter = document.getElementById('statusFilter');
        const deliveryStatusFilter = document.getElementById('deliveryStatusFilter');
        const searchInput = document.getElementById('tableSearch');
        
        this.activeFilters = {
            ufFilter: ufFilter ? Array.from(ufFilter.selectedOptions)
                .map(opt => opt.value)
                .filter(v => v && v !== '' && v !== 'Todos Estados') : [],
            weekFilter: weekFilter ? Array.from(weekFilter.selectedOptions)
                .map(opt => parseInt(opt.value))
                .filter(v => !isNaN(v)) : [],
            statusFilter: statusFilter ? Array.from(statusFilter.selectedOptions)
                .map(opt => opt.value)
                .filter(v => v && v !== '' && v !== 'Todos Status') : [],
            deliveryStatusFilter: deliveryStatusFilter ? deliveryStatusFilter.value : '',
            searchFilter: searchInput ? searchInput.value.trim() : ''
        };
        
        this.updateFilterIndicators();
    }
    
    updateFilterIndicators() {
        const indicator = document.getElementById('activeFiltersIndicator');
        if (!indicator) return;
        
        indicator.innerHTML = '';
        
        // Contar filtros ativos
        let activeCount = 0;
        let filterTexts = [];
        
        // UF Filter
        if (this.activeFilters.ufFilter.length > 0) {
            activeCount++;
            if (this.activeFilters.ufFilter.length <= 3) {
                filterTexts.push(`UF: ${this.activeFilters.ufFilter.join(', ')}`);
            } else {
                filterTexts.push(`UF: ${this.activeFilters.ufFilter.length} estados`);
            }
        }
        
        // Week Filter
        if (this.activeFilters.weekFilter.length > 0) {
            activeCount++;
            if (this.activeFilters.weekFilter.length <= 3) {
                filterTexts.push(`Semana: ${this.activeFilters.weekFilter.join(', ')}`);
            } else {
                filterTexts.push(`Semana: ${this.activeFilters.weekFilter.length} semanas`);
            }
        }
        
        // Status Filter
        if (this.activeFilters.statusFilter.length > 0) {
            activeCount++;
            filterTexts.push(`JAMEF: ${this.activeFilters.statusFilter.length} status`);
        }
        
        // Delivery Status
        if (this.activeFilters.deliveryStatusFilter) {
            activeCount++;
            filterTexts.push(`Entrega: ${this.activeFilters.deliveryStatusFilter}`);
        }
        
        // Search
        if (this.activeFilters.searchFilter) {
            activeCount++;
            filterTexts.push(`Busca: "${this.activeFilters.searchFilter.substring(0, 20)}${this.activeFilters.searchFilter.length > 20 ? '...' : ''}"`);
        }
        
        // Atualizar título do header
        const headerTitle = document.querySelector('.header h1');
        if (headerTitle) {
            const baseTitle = 'Dashboard de Performance de Entregas';
            if (activeCount > 0) {
                headerTitle.innerHTML = `<i class="fas fa-chart-line"></i> ${baseTitle} <span class="filter-count">(${activeCount} filtro${activeCount !== 1 ? 's' : ''})</span>`;
            } else {
                headerTitle.innerHTML = `<i class="fas fa-chart-line"></i> ${baseTitle}`;
            }
        }
        
        // Adicionar badges de filtro ativo
        filterTexts.forEach(text => {
            const badge = document.createElement('span');
            badge.className = 'active-filter-badge';
            badge.textContent = text;
            badge.style.cssText = `
                background: linear-gradient(135deg, #3498db, #2980b9);
                color: white;
                padding: 4px 10px;
                border-radius: 15px;
                font-size: 0.8rem;
                font-weight: 500;
                display: inline-flex;
                align-items: center;
                gap: 5px;
                white-space: nowrap;
            `;
            indicator.appendChild(badge);
        });
        
        if (filterTexts.length === 0) {
            const noFilterBadge = document.createElement('span');
            noFilterBadge.className = 'active-filter-badge';
            noFilterBadge.textContent = 'Sem filtros';
            noFilterBadge.style.cssText = `
                background: #95a5a6;
                color: white;
                padding: 4px 10px;
                border-radius: 15px;
                font-size: 0.8rem;
                font-weight: 500;
            `;
            indicator.appendChild(noFilterBadge);
        }
    }
    
    applyFilters() {
        console.log('🎯 Aplicando filtros...');
        
        if (this.allData.length === 0) {
            this.filteredData = [];
            this.updateDashboard();
            return;
        }
        
        // Atualizar filtros ativos primeiro
        this.updateActiveFilters();
        
        let result = [...this.allData];
        
        // 1. Filtro por UF
        if (this.activeFilters.ufFilter.length > 0) {
            result = result.filter(item => this.activeFilters.ufFilter.includes(item.ufEntrega));
        }
        
        // 2. Filtro por Semana
        if (this.activeFilters.weekFilter.length > 0) {
            result = result.filter(item => this.activeFilters.weekFilter.includes(item.semana));
        }
        
        // 3. Filtro por Status JAMEF
        if (this.activeFilters.statusFilter.length > 0) {
            result = result.filter(item => this.activeFilters.statusFilter.includes(item.statusJamef));
        }
        
        // 4. Filtro por Status Entrega
        if (this.activeFilters.deliveryStatusFilter && this.activeFilters.deliveryStatusFilter !== '') {
            result = result.filter(item => item.status === this.activeFilters.deliveryStatusFilter);
        }
        
        // 5. Filtro por busca de texto
        if (this.activeFilters.searchFilter) {
            const searchTerm = this.activeFilters.searchFilter.toLowerCase();
            result = result.filter(item => {
                return Object.values(item).some(val => 
                    val !== null && 
                    val !== undefined && 
                    val.toString().toLowerCase().includes(searchTerm)
                );
            });
        }
        
        this.filteredData = result;
        this.currentPage = 1;
        
        console.log(`✅ Filtros aplicados: ${this.filteredData.length} registros`);
        this.updateDashboard();
    }
    
    resetFilters() {
        console.log('🔄 Resetando filtros...');
        
        // Resetar todos os selects múltiplos
        ['ufFilter', 'weekFilter', 'statusFilter'].forEach(id => {
            const select = document.getElementById(id);
            if (select) {
                Array.from(select.options).forEach(option => {
                    option.selected = false;
                });
                if (select.options.length > 0) {
                    select.options[0].selected = true;
                }
            }
        });
        
        // Resetar select simples
        const deliveryStatusFilter = document.getElementById('deliveryStatusFilter');
        if (deliveryStatusFilter) {
            deliveryStatusFilter.selectedIndex = 0;
        }
        
        // Limpar busca
        const searchInput = document.getElementById('tableSearch');
        if (searchInput) {
            searchInput.value = '';
        }
        
        // Atualizar filtros ativos
        this.activeFilters = {
            ufFilter: [],
            weekFilter: [],
            statusFilter: [],
            deliveryStatusFilter: '',
            searchFilter: ''
        };
        
        // Atualizar indicadores
        this.updateFilterIndicators();
        
        // Reaplicar filtros
        this.applyFilters();
    }
    
    updateDashboard() {
        console.log('📊 Atualizando dashboard...');
        
        this.calculateStats();
        this.updateKPIs();
        this.updateCharts();
        this.updateTable();
        this.updateMapData();
        this.updateTimestamp();
        
        console.log('✅ Dashboard atualizado');
    }
    
    calculateStats() {
        const total = this.filteredData.length;
        const onTime = this.filteredData.filter(d => d.status === 'On time').length;
        const lateTime = this.filteredData.filter(d => d.status === 'Late time').length;
        const pendente = this.filteredData.filter(d => d.status === 'Pendente').length;
        const onTimeRate = total > 0 ? Math.round((onTime / total) * 100) : 0;
        
        // Contar estados únicos
        const estadosEntrega = new Set(this.filteredData.map(d => d.ufEntrega).filter(Boolean));
        
        this.stats = {
            total,
            onTime,
            lateTime,
            pendente,
            onTimeRate,
            estados: estadosEntrega,
            estadosCount: estadosEntrega.size
        };
    }
    
    updateKPIs() {
        // Elementos KPI
        const elements = {
            total: document.getElementById('kpiTotal'),
            onTime: document.getElementById('kpiOnTime'),
            late: document.getElementById('kpiLate'),
            states: document.getElementById('kpiStates')
        };
        
        // Atualizar valores
        if (elements.total) {
            elements.total.textContent = this.stats.total.toLocaleString('pt-BR');
        }
        
        if (elements.onTime) {
            elements.onTime.textContent = `${this.stats.onTimeRate}%`;
        }
        
        if (elements.late) {
            elements.late.textContent = this.stats.lateTime.toLocaleString('pt-BR');
        }
        
        if (elements.states) {
            elements.states.textContent = this.stats.estadosCount;
        }
        
        // Atualizar tendências
        const kpiTrends = document.querySelectorAll('.kpi-trend');
        if (kpiTrends.length >= 4) {
            kpiTrends[0].innerHTML = `<i class="fas fa-chart-line"></i> ${this.stats.total} total`;
            kpiTrends[1].innerHTML = `<i class="fas ${this.stats.onTimeRate >= 90 ? 'fa-arrow-up' : 'fa-arrow-down'}"></i> ${this.stats.onTimeRate}%`;
            kpiTrends[2].innerHTML = `<i class="fas fa-exclamation-triangle"></i> ${this.stats.lateTime} atrasos`;
            kpiTrends[3].innerHTML = `<i class="fas fa-map-marked"></i> ${this.stats.estadosCount} estados`;
        }
    }
    
    initializeCharts() {
        console.log('📈 Inicializando gráficos...');
        
        // Destruir gráficos existentes
        Object.values(this.charts).forEach(chart => {
            if (chart && typeof chart.destroy === 'function') {
                chart.destroy();
            }
        });
        
        this.charts = {};
        
        // 1. Gráfico de Pizza - Status
        const statusCtx = document.getElementById('statusPieChart');
        if (statusCtx) {
            this.charts.statusPie = new Chart(statusCtx.getContext('2d'), {
                type: 'doughnut',
                data: {
                    labels: ['On Time', 'Late Time', 'Pendente'],
                    datasets: [{
                        data: [0, 0, 0],
                        backgroundColor: ['#2ecc71', '#e74c3c', '#f39c12'],
                        borderWidth: 2,
                        borderColor: '#fff',
                        hoverOffset: 15
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            display: false
                        },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    const label = context.label || '';
                                    const value = context.parsed;
                                    const total = context.dataset.data.reduce((a, b) => a + b, 0);
                                    const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
                                    return `${label}: ${value} (${percentage}%)`;
                                }
                            }
                        }
                    }
                }
            });
        }
        
        // 2. Gráfico de Barras - Top Estados
        const topCtx = document.getElementById('topStatesChart');
        if (topCtx) {
            this.charts.topStates = new Chart(topCtx.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: [],
                    datasets: [{
                        label: 'Volume',
                        data: [],
                        backgroundColor: '#1abc9c',
                        borderRadius: 6,
                        borderSkipped: false
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    indexAxis: 'y',
                    plugins: {
                        legend: { 
                            display: true,
                            position: 'top',
                            align: 'center',
                            labels: {
                                padding: 15,
                                usePointStyle: true,
                                pointStyle: 'rect',
                                boxWidth: 12,
                                boxHeight: 12,
                                font: {
                                    size: 12,
                                    weight: 'bold'
                                }
                            }
                        }
                    },
                    scales: {
                        x: { 
                            beginAtZero: true,
                            grid: {
                                color: 'rgba(0,0,0,0.05)'
                            },
                            ticks: {
                                precision: 0
                            }
                        }
                    }
                }
            });
        }
        
        // 3. Gráfico de Performance por UF
        const performanceCtx = document.getElementById('performanceChart');
        if (performanceCtx) {
            this.charts.performance = new Chart(performanceCtx.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: [],
                    datasets: [{
                        label: 'On Time Rate (%)',
                        data: [],
                        backgroundColor: '#3498db',
                        borderRadius: 6
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { 
                            display: true,
                            position: 'top',
                            align: 'center',
                            labels: {
                                padding: 15,
                                usePointStyle: true,
                                pointStyle: 'rect',
                                boxWidth: 12,
                                boxHeight: 12,
                                font: {
                                    size: 12,
                                    weight: 'bold'
                                }
                            }
                        }
                    },
                    scales: {
                        y: { 
                            beginAtZero: true,
                            max: 100,
                            grid: {
                                color: 'rgba(0,0,0,0.05)'
                            },
                            ticks: {
                                callback: function(value) {
                                    return value + '%';
                                }
                            }
                        }
                    }
                }
            });
        }
        
        // 4. Gráfico Empilhado - NF por Status (linha ~696)
const stackedNFCtx = document.getElementById('stackedNFChart');
if (stackedNFCtx) {
    this.charts.stackedNF = new Chart(stackedNFCtx.getContext('2d'), {
        type: 'bar',
        data: {
            labels: ['Notas Fiscais'],
            datasets: [
                {
                    label: 'On Time',
                    data: [0],
                    backgroundColor: '#2ecc71',
                    borderColor: '#27ae60',
                    borderWidth: 1
                },
                {
                    label: 'Late Time',
                    data: [0],
                    backgroundColor: '#e74c3c',
                    borderColor: '#c0392b',
                    borderWidth: 1
                }
            ]
        },
        plugins: [ValueLabelsPlugin],
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                valueLabelsPlugin: { insideColor: '#ffffff', totalColor: '#2c3e50' },
                legend: {
                    display: true,
                    position: 'left',  // ← ALTERADO DE 'top' PARA 'left'
                    align: 'center',   // ← Isso agora alinha verticalmente no centro
                    labels: {
                        padding: 15,
                        usePointStyle: true,
                        pointStyle: 'rect',
                        boxWidth: 12,
                        boxHeight: 12,
                        font: {
                            size: 12,
                            weight: 'bold'
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                const label = context.dataset.label || '';
                                const value = context.parsed.y;
                                const total = context.chart.data.datasets.reduce((sum, dataset) => sum + dataset.data[0], 0);
                                const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
                                return `${label}: ${value} (${percentage}%)`;
                            }
                        }
                    }
                }
            },
            scales: {
                x: {
                    stacked: true,
                    grid: {
                        display: false
                    }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    grid: {
                        color: 'rgba(0,0,0,0.05)'
                    },
                    ticks: {
                        precision: 0
                    }
                }
            }
        }
    });
}

// 5. Gráfico Empilhado - Entregas por UF (linha ~756)
const stackedUFCtx = document.getElementById('stackedUFChart');
if (stackedUFCtx) {
    this.charts.stackedUF = new Chart(stackedUFCtx.getContext('2d'), {
        type: 'bar',
        data: {
            labels: [],
            datasets: [
                {
                    label: 'On Time',
                    data: [],
                    backgroundColor: '#2ecc71',
                    borderColor: '#27ae60',
                    borderWidth: 1
                },
                {
                    label: 'Late Time',
                    data: [],
                    backgroundColor: '#e74c3c',
                    borderColor: '#c0392b',
                    borderWidth: 1
                }
            ]
        },
        plugins: [ValueLabelsPlugin],
        options: {
            layout: { 
                padding: { 
                    top: 10, 
                    right: 10, 
                    bottom: 18, 
                    left: 10 
                } 
            },
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                valueLabelsPlugin: { insideColor: '#ffffff', totalColor: '#2c3e50' },
                legend: {
                    display: true,
                    position: 'left',  // ← ALTERADO DE 'top' PARA 'left'
                    align: 'center',   // ← Isso agora alinha verticalmente no centro
                    labels: {
                        padding: 15,
                        usePointStyle: true,
                        pointStyle: 'rect',
                        boxWidth: 12,
                        boxHeight: 12,
                        font: {
                            size: 12,
                            weight: 'bold'
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                const label = context.dataset.label || '';
                                const value = context.parsed.y;
                                const datasetIndex = context.datasetIndex;
                                const dataIndex = context.dataIndex;
                                const total = context.chart.data.datasets.reduce((sum, dataset) => sum + dataset.data[dataIndex], 0);
                                const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
                                return `${label}: ${value} (${percentage}%)`;
                            }
                        }
                    }
                }
            },
            scales: {
                x: {
                    stacked: true,
                    grid: {
                        display: false
                    },
                    ticks: {
                        maxRotation: 45,
                        minRotation: 45
                    }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    grid: {
                        color: 'rgba(0,0,0,0.05)'
                    },
                    ticks: {
                        precision: 0
                    }
                }
            }
        }
    });
}
        
        console.log('✅ Gráficos inicializados');
    }
    
    updateCharts() {
        console.log('🔄 Atualizando gráficos...');
        
        if (!this.charts.statusPie) {
            console.warn('⚠️ Gráficos não inicializados');
            return;
        }
        
        // 1. Atualizar gráfico de pizza
        const onTime = this.filteredData.filter(d => d.status === 'On time').length;
        const lateTime = this.filteredData.filter(d => d.status === 'Late time').length;
        const pendente = this.filteredData.filter(d => d.status === 'Pendente').length;
        
        this.charts.statusPie.data.datasets[0].data = [onTime, lateTime, pendente];
        this.charts.statusPie.update('none');
        
        // Atualizar legenda do gráfico de pizza
        this.updatePieChartLegend(onTime, lateTime, pendente);
        
        // 2. Atualizar gráfico de barras (top estados)
        this.updateTopStatesChart();
        
        // 3. Atualizar gráfico de performance
        this.updatePerformanceChart();
        
        // 4. Atualizar gráfico empilhado de NF
        this.updateStackedNFChart();
        
        // 5. Atualizar gráfico empilhado por UF
        this.updateStackedUFChart();
        
        console.log('✅ Gráficos atualizados');
    }
    
    updatePieChartLegend(onTime, lateTime, pendente) {
        const legendContainer = document.getElementById('pieChartLegend');
        if (!legendContainer) return;
        
        const total = onTime + lateTime + pendente;
        
        legendContainer.innerHTML = `
            <div class="legend-item">
                <span class="legend-color" style="background-color: #2ecc71"></span>
                <span class="legend-text">On Time: ${onTime} (${total > 0 ? Math.round((onTime/total)*100) : 0}%)</span>
            </div>
            <div class="legend-item">
                <span class="legend-color" style="background-color: #e74c3c"></span>
                <span class="legend-text">Late Time: ${lateTime} (${total > 0 ? Math.round((lateTime/total)*100) : 0}%)</span>
            </div>
            <div class="legend-item">
                <span class="legend-color" style="background-color: #f39c12"></span>
                <span class="legend-text">Pendente: ${pendente} (${total > 0 ? Math.round((pendente/total)*100) : 0}%)</span>
            </div>
        `;
    }
    
    updateTopStatesChart() {
        if (!this.charts.topStates) return;
        
        const metricElement = document.getElementById('topMetric');
        const metric = metricElement ? metricElement.value : 'volume';
        
        let stateData = {};
        
        if (metric === 'volume') {
            // Contar entregas por estado
            this.filteredData.forEach(item => {
                const state = item.ufEntrega;
                if (state) {
                    stateData[state] = (stateData[state] || 0) + 1;
                }
            });
        } else if (metric === 'atraso') {
            // Atrasos por estado
            this.filteredData.forEach(item => {
                if (item.status === 'Late time') {
                    const state = item.ufEntrega;
                    if (state) {
                        stateData[state] = (stateData[state] || 0) + 1;
                    }
                }
            });
        } else if (metric === 'ontime') {
            // On Time por estado
            this.filteredData.forEach(item => {
                if (item.status === 'On time') {
                    const state = item.ufEntrega;
                    if (state) {
                        stateData[state] = (stateData[state] || 0) + 1;
                    }
                }
            });
        }
        
        // Ordenar e pegar top 10
        const sorted = Object.entries(stateData)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);
        
        const states = sorted.map(s => s[0]);
        const counts = sorted.map(s => s[1]);
        
        // Atualizar gráfico
        this.charts.topStates.data.labels = states;
        this.charts.topStates.data.datasets[0].data = counts;
        this.charts.topStates.data.datasets[0].label = 
            metric === 'atraso' ? 'Atrasos' : 
            metric === 'ontime' ? 'On Time' : 'Volume';
        
        this.charts.topStates.update('none');
        
        // Atualizar legenda do top states
        this.updateTopStatesLegend(states, counts, metric);
    }
    
    updateTopStatesLegend(states, counts, metric) {
        const legendContainer = document.getElementById('topStatesLegend');
        if (!legendContainer) return;
        
        let legendHTML = '';
        const metricText = metric === 'atraso' ? 'Atrasos' : metric === 'ontime' ? 'On Time' : 'Volume';
        
        counts.forEach((count, index) => {
            const state = states[index];
            legendHTML += `
                <div class="legend-item">
                    <span class="legend-color" style="background-color: #1abc9c"></span>
                    <span class="legend-text">${state}: ${count} ${metricText.toLowerCase()}</span>
                </div>
            `;
        });
        
        legendContainer.innerHTML = legendHTML;
    }
    
    updatePerformanceChart() {
        if (!this.charts.performance) return;
        
        // Calcular On Time Rate por UF
        const statePerformance = {};
        
        // Primeiro contar total e on time por estado
        this.filteredData.forEach(item => {
            const state = item.ufEntrega;
            if (state) {
                if (!statePerformance[state]) {
                    statePerformance[state] = { total: 0, onTime: 0 };
                }
                statePerformance[state].total++;
                if (item.status === 'On time') {
                    statePerformance[state].onTime++;
                }
            }
        });
        
        // Calcular porcentagem
        const performanceData = [];
        Object.entries(statePerformance).forEach(([state, data]) => {
            const rate = data.total > 0 ? Math.round((data.onTime / data.total) * 100) : 0;
            performanceData.push({ state, rate });
        });
        
        // Ordenar por rate (do melhor para o pior)
        performanceData.sort((a, b) => b.rate - a.rate);
        
        const states = performanceData.map(d => d.state);
        const rates = performanceData.map(d => d.rate);
        
        // Atualizar gráfico
        this.charts.performance.data.labels = states.slice(0, 10);
        this.charts.performance.data.datasets[0].data = rates.slice(0, 10);
        this.charts.performance.update('none');
        
        // Atualizar legenda do performance chart
        this.updatePerformanceLegend(states.slice(0, 10), rates.slice(0, 10));
    }
    
    updatePerformanceLegend(states, rates) {
        const legendContainer = document.getElementById('performanceLegend');
        if (!legendContainer) return;
        
        let legendHTML = '';
        
        rates.forEach((rate, index) => {
            const state = states[index];
            let rateClass = 'text-success';
            if (rate < 70) rateClass = 'text-danger';
            else if (rate < 85) rateClass = 'text-warning';
            
            legendHTML += `
                <div class="legend-item">
                    <span class="legend-color" style="background-color: #3498db"></span>
                    <span class="legend-text">${state}: <span class="${rateClass}">${rate}%</span></span>
                </div>
            `;
        });
        
        legendContainer.innerHTML = legendHTML;
    }
    
    updateStackedNFChart() {
        if (!this.charts.stackedNF) return;
        
        const onTime = this.filteredData.filter(d => d.status === 'On time').length;
        const lateTime = this.filteredData.filter(d => d.status === 'Late time').length;
        const total = onTime + lateTime;
        
        // Atualizar dados do gráfico
        this.charts.stackedNF.data.datasets[0].data = [onTime];
        this.charts.stackedNF.data.datasets[1].data = [lateTime];
        
        // Atualizar gráfico
        this.charts.stackedNF.update('none');
        
        // Atualizar legenda do gráfico de NF empilhado
        this.updateStackedNFLegend(onTime, lateTime, total);
    }

    updateStackedNFLegend(onTime, lateTime, total) {
        const legendContainer = document.getElementById('stackedNFLegend');
        if (!legendContainer) return;
        
        const onTimePercentage = total > 0 ? Math.round((onTime / total) * 100) : 0;
        const lateTimePercentage = total > 0 ? Math.round((lateTime / total) * 100) : 0;
        
        legendContainer.innerHTML = `
            <div class="legend-item">
                <span class="legend-color" style="background-color: #2ecc71"></span>
                <span class="legend-text">On Time: ${onTime} (${onTimePercentage}%)</span>
            </div>
            <div class="legend-item">
                <span class="legend-color" style="background-color: #e74c3c"></span>
                <span class="legend-text">Late Time: ${lateTime} (${lateTimePercentage}%)</span>
            </div>
            <div class="legend-item">
                <span class="legend-text" style="font-weight: bold; color: #2c3e50;">Total: ${total} notas fiscais</span>
            </div>
        `;
    }
    
    updateStackedUFChart() {
        if (!this.charts.stackedUF) return;
        
        // Agrupar dados por UF
        const ufData = {};
        
        this.filteredData.forEach(item => {
            const uf = item.ufEntrega;
            if (!uf) return;
            
            if (!ufData[uf]) {
                ufData[uf] = { onTime: 0, lateTime: 0 };
            }
            
            if (item.status === 'On time') {
                ufData[uf].onTime++;
            } else if (item.status === 'Late time') {
                ufData[uf].lateTime++;
            }
        });
        
        // Ordenar por volume total (decrescente)
        const sortedUfs = Object.entries(ufData)
            .map(([uf, data]) => ({
                uf,
                ...data,
                total: data.onTime + data.lateTime
            }))
            .sort((a, b) => b.total - a.total);
        
        // Limitar a 12 UFs para não ficar muito poluído
        const displayUfs = sortedUfs.slice(0, 12);
        
        // Preparar dados para o gráfico
        const ufs = displayUfs.map(item => item.uf);
        const onTimeData = displayUfs.map(item => item.onTime);
        const lateTimeData = displayUfs.map(item => item.lateTime);
        
        // Atualizar gráfico
        this.charts.stackedUF.data.labels = ufs;
        this.charts.stackedUF.data.datasets[0].data = onTimeData;
        this.charts.stackedUF.data.datasets[1].data = lateTimeData;
        
        this.charts.stackedUF.update('none');
        
        // Atualizar legenda do gráfico empilhado por UF
        this.updateStackedUFLegend(displayUfs);
    }

    updateStackedUFLegend(ufsData) {
        const legendContainer = document.getElementById('stackedUFLegend');
        if (!legendContainer) return;
        
        let legendHTML = '';
        
        ufsData.forEach(ufData => {
            const total = ufData.onTime + ufData.lateTime;
            const onTimePercentage = total > 0 ? Math.round((ufData.onTime / total) * 100) : 0;
            const lateTimePercentage = total > 0 ? Math.round((ufData.lateTime / total) * 100) : 0;
            
            legendHTML += `
                <div class="legend-item">
                    <span class="legend-color" style="background-color: #2ecc71"></span>
                    <span class="legend-color" style="background-color: #e74c3c; margin-left: 2px;"></span>
                    <span class="legend-text">${ufData.uf}: ${total} total (${onTimePercentage}% On Time)</span>
                </div>
            `;
        });
        
        legendContainer.innerHTML = legendHTML;
    }
    
    renderMap() {
        console.log('🗺️ Renderizando mapa...');
        
        const mapContainer = document.getElementById('brazilMap');
        if (!mapContainer) {
            console.error('❌ Container do mapa não encontrado');
            return;
        }
        
        // Inicializar mapa do Brasil
        this.brazilMap = L.map('brazilMap').setView([-15, -55], 4);
        
        // Adicionar tile layer
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap contributors',
            maxZoom: 8,
            minZoom: 3
        }).addTo(this.brazilMap);
        
        // Adicionar controle de escala
        L.control.scale().addTo(this.brazilMap);
        
        console.log('✅ Mapa renderizado');
    }
    
    updateMapData() {
        console.log('📍 Atualizando dados do mapa...');
        
        if (!this.brazilMap) {
            console.warn('⚠️ Mapa não inicializado');
            return;
        }
        
        // Calcular volumes por estado
        this.mapData = {};
        
        this.filteredData.forEach(item => {
            if (item.ufEntrega) {
                this.mapData[item.ufEntrega] = (this.mapData[item.ufEntrega] || 0) + 1;
            }
        });
        
        // Atualizar mapa
        this.updateMap();
        
        console.log('✅ Dados do mapa atualizados');
    }
    
    updateMap() {
        if (!this.brazilMap) return;
        
        // Limpar marcadores existentes
        this.brazilMap.eachLayer((layer) => {
            if (layer instanceof L.Marker) {
                this.brazilMap.removeLayer(layer);
            }
        });
        
        // Coordenadas aproximadas dos estados brasileiros
        const stateCoordinates = {
            'AC': [-8.77, -70.55], 'AL': [-9.71, -35.73], 'AM': [-3.47, -65.10], 'AP': [1.41, -51.77],
            'BA': [-12.96, -41.70], 'CE': [-5.20, -39.53], 'DF': [-15.83, -47.86], 'ES': [-19.19, -40.34],
            'GO': [-15.98, -49.86], 'MA': [-5.42, -45.44], 'MG': [-18.10, -44.38], 'MS': [-20.51, -54.54],
            'MT': [-12.64, -55.42], 'PA': [-3.79, -52.48], 'PB': [-7.28, -36.72], 'PE': [-8.38, -37.86],
            'PI': [-6.60, -42.28], 'PR': [-24.89, -51.55], 'RJ': [-22.25, -42.66], 'RN': [-5.81, -36.59],
            'RO': [-10.83, -63.34], 'RR': [1.99, -61.33], 'RS': [-30.17, -53.50], 'SC': [-27.45, -50.95],
            'SE': [-10.57, -37.45], 'SP': [-22.19, -48.79], 'TO': [-9.46, -48.26]
        };
        
        // Adicionar marcadores para cada estado com dados
        Object.keys(stateCoordinates).forEach(sigla => {
            const count = this.mapData[sigla] || 0;
            
            if (count > 0) {
                const [lat, lon] = stateCoordinates[sigla];
                
                // Determinar cor baseada no volume
                let color = '#3498db';
                if (count > 5) color = '#2ecc71';
                if (count > 15) color = '#f39c12';
                if (count > 30) color = '#e74c3c';
                
                // Determinar tamanho
                const size = Math.min(30 + (count * 2), 60);
                
                // Criar marcador customizado
                const icon = L.divIcon({
                    className: 'custom-marker',
                    html: `
                        <div style="
                            width: ${size}px;
                            height: ${size}px;
                            background: ${color};
                            border-radius: 50%;
                            border: 3px solid white;
                            box-shadow: 0 2px 5px rgba(0,0,0,0.3);
                            display: flex;
                            align-items: center;
                            justify-content: center;
                            color: white;
                            font-weight: bold;
                            font-size: ${Math.max(12, Math.min(16, size/3))}px;
                        ">
                            ${count}
                        </div>
                    `,
                    iconSize: [size, size],
                    iconAnchor: [size/2, size/2]
                });
                
                const marker = L.marker([lat, lon], { icon: icon })
                    .addTo(this.brazilMap)
                    .bindTooltip(`
                        <div style="font-weight: bold; margin-bottom: 5px;">${sigla}</div>
                        <div>Entregas: ${count}</div>
                    `);
                
                // Adicionar evento de clique para filtrar
                marker.on('click', () => {
                    const ufFilter = document.getElementById('ufFilter');
                    const option = Array.from(ufFilter.options).find(opt => opt.value === sigla);
                    
                    if (option) {
                        option.selected = !option.selected;
                        this.updateActiveFilters();
                        this.applyFilters();
                    }
                });
            }
        });
    }
    
    updateTable() {
        console.log('📋 Atualizando tabela...');
        
        const tbody = document.querySelector('#dataTable tbody');
        if (!tbody) {
            console.error('❌ TBody não encontrado');
            return;
        }
        
        tbody.innerHTML = '';
        
        if (this.filteredData.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center py-5">
                        <i class="fas fa-inbox fa-3x mb-3 text-muted"></i>
                        <p class="h5 text-muted">Nenhum dado encontrado com os filtros atuais</p>
                        <p class="text-muted">Tente ajustar os filtros ou recarregar os dados</p>
                    </td>
                </tr>
            `;
            
            const tableInfo = document.getElementById('tableInfo');
            if (tableInfo) {
                tableInfo.textContent = 'Mostrando 0 de 0 registros';
            }
            
            return;
        }
        
        // Paginação
        const start = (this.currentPage - 1) * this.rowsPerPage;
        const end = Math.min(start + this.rowsPerPage, this.filteredData.length);
        const pageData = this.filteredData.slice(start, end);
        
        // Renderizar dados
        pageData.forEach(item => {
            const row = document.createElement('tr');
            
            // Determinar classe do status
            let statusClass = '';
            let statusText = item.status || 'Pendente';
            
            if (item.status === 'On time') {
                statusClass = 'status-ontime';
            } else if (item.status === 'Late time') {
                statusClass = 'status-latetime';
            } else {
                statusClass = 'status-pending';
            }
            
            // Tempo em dias
            let tempoDisplay = '-';
            let tempoClass = '';
            if (item.tempoDias !== null && item.tempoDias !== undefined) {
                tempoDisplay = item.tempoDias > 0 ? `+${item.tempoDias}` : item.tempoDias.toString();
                tempoClass = item.tempoDias > 0 ? 'text-danger' : item.tempoDias < 0 ? 'text-success' : '';
            }
            
            // Formatar datas para tabela
            const formatDateForTable = (dateStr) => {
                if (!dateStr || dateStr === '') return '-';
                try {
                    const date = new Date(dateStr);
                    if (isNaN(date.getTime())) return dateStr;
                    return date.toLocaleDateString('pt-BR');
                } catch (error) {
                    return dateStr;
                }
            };
            
            row.innerHTML = `
                <td>
                    <span class="state-badge state-entrega">
                        ${item.ufEntrega || '-'}
                    </span>
                </td>
                <td>${formatDateForTable(item.dataPrevisao)}</td>
                <td>${formatDateForTable(item.dataRealizacao)}</td>
                <td>
                    <span class="status-jamef ${item.statusJamef && item.statusJamef.includes('Realizada') ? 'text-success' : 'text-warning'}">
                        ${item.statusJamef || '-'}
                    </span>
                </td>
                <td><strong class="invoice-number">${item.notaFiscal || '-'}</strong></td>
                <td>
                    <span class="status-badge ${statusClass}">
                        ${statusText}
                    </span>
                </td>
                <td>
                    <span class="week-badge">
                        ${item.semana || '-'}
                    </span>
                </td>
                <td class="${tempoClass} font-weight-bold">
                    ${tempoDisplay}
                </td>
            `;
            
            tbody.appendChild(row);
        });
        
        // Atualizar controles de paginação
        const totalPages = Math.ceil(this.filteredData.length / this.rowsPerPage);
        
        const pageInfo = document.getElementById('pageInfo');
        if (pageInfo) {
            pageInfo.textContent = `Página ${this.currentPage} de ${totalPages}`;
        }
        
        const prevButton = document.getElementById('prevPage');
        const nextButton = document.getElementById('nextPage');
        
        if (prevButton) {
            prevButton.disabled = this.currentPage <= 1;
        }
        
        if (nextButton) {
            nextButton.disabled = this.currentPage >= totalPages;
        }
        
        // Atualizar informação da tabela
        const tableInfo = document.getElementById('tableInfo');
        if (tableInfo) {
            tableInfo.textContent = 
                `Mostrando ${start + 1}-${end} de ${this.filteredData.length} registros`;
        }
    }
    
    prevPage() {
        if (this.currentPage > 1) {
            this.currentPage--;
            this.updateTable();
        }
    }
    
    nextPage() {
        const totalPages = Math.ceil(this.filteredData.length / this.rowsPerPage);
        if (this.currentPage < totalPages) {
            this.currentPage++;
            this.updateTable();
        }
    }
    
    updateTimestamp() {
        const now = new Date();
        
        // Formatar data e hora
        const dateStr = now.toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
        
        const timeStr = now.toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit'
        });
        
        // Atualizar elementos
        const timestampElement = document.getElementById('analysisTimestamp');
        const lastUpdateElement = document.getElementById('lastUpdate');
        const dateRangeElement = document.getElementById('currentDateRange');
        
        if (timestampElement) {
            timestampElement.textContent = `${dateStr} ${timeStr}`;
        }
        
        if (lastUpdateElement) {
            lastUpdateElement.textContent = `Última atualização: ${dateStr} ${timeStr}`;
        }
        
        // Atualizar período no cabeçalho se houver dados
        if (dateRangeElement && this.filteredData.length > 0) {
            const dates = this.filteredData
                .filter(d => d._forecastDate)
                .map(d => d._forecastDate)
                .filter(d => d instanceof Date && !isNaN(d.getTime()));
            
            if (dates.length > 0) {
                const minDate = new Date(Math.min(...dates));
                const maxDate = new Date(Math.max(...dates));
                
                const formatDate = (date) => date.toLocaleDateString('pt-BR');
                
                dateRangeElement.textContent = 
                    `Período: ${formatDate(minDate)} a ${formatDate(maxDate)}`;
            }
        }
    }
    
    async refreshData() {
        console.log('🔄 Recarregando dados...');
        
        const btn = document.getElementById('refreshData');
        const icon = btn?.querySelector('i');
        
        if (btn && icon) {
            // Animação de loading
            btn.classList.add('loading');
            icon.classList.add('fa-spin');
            btn.disabled = true;
        }
        
        try {
            // Recarregar dados
            await this.loadData();
            
            // Feedback visual de sucesso
            if (btn) {
                btn.classList.remove('loading');
                btn.classList.add('success');
                
                setTimeout(() => {
                    btn.classList.remove('success');
                }, 1500);
            }
            
            console.log('✅ Dados recarregados com sucesso');
            
        } catch (error) {
            console.error('❌ Erro ao recarregar dados:', error);
            
            if (btn) {
                btn.classList.add('error');
                
                setTimeout(() => {
                    btn.classList.remove('error');
                }, 1500);
            }
            
        } finally {
            // Restaurar botão
            if (btn && icon) {
                setTimeout(() => {
                    icon.classList.remove('fa-spin');
                    btn.disabled = false;
                }, 500);
            }
        }
    }
    
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }
}

// Inicializar dashboard
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚀 Dashboard inicializando...');
    window.dashboard = new TransportDashboard();
});

// CSS dinâmico
document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
        .state-badge {
            display: inline-block;
            padding: 4px 10px;
            border-radius: 12px;
            font-weight: bold;
            font-size: 0.85rem;
            min-width: 40px;
            text-align: center;
        }
        
        .state-entrega {
            background: linear-gradient(135deg, #e3f2fd, #bbdefb);
            color: #1565c0;
            border: 1px solid #90caf9;
        }
        
        .status-badge {
            padding: 6px 12px;
            border-radius: 20px;
            font-size: 0.85rem;
            font-weight: 600;
            min-width: 80px;
            text-align: center;
        }
        
        .status-ontime {
            background: #d4edda;
            color: #155724;
        }
        
        .status-latetime {
            background: #f8d7da;
            color: #721c24;
        }
        
        .status-pending {
            background: #fff3cd;
            color: #856404;
        }
        
        .invoice-number {
            font-family: 'Courier New', monospace;
            font-weight: bold;
        }
        
        .week-badge {
            display: inline-block;
            padding: 4px 8px;
            background: #e9ecef;
            color: #495057;
            border-radius: 10px;
            font-weight: bold;
            font-size: 0.85rem;
        }
        
        .text-danger { color: #dc3545 !important; }
        .text-success { color: #28a745 !important; }
        .text-warning { color: #ffc107 !important; }
        
        /* Estilos para os filtros ativos */
        .filter-count {
            background: #3498db;
            color: white;
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 0.8rem;
            font-weight: 500;
            margin-left: 8px;
            vertical-align: middle;
        }
        
        .active-filters {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            max-width: 400px;
            font-size: 0.85rem;
        }
        
        .active-filter-badge {
            background: linear-gradient(135deg, #3498db, #2980b9);
            color: white;
            padding: 4px 10px;
            border-radius: 15px;
            font-size: 0.8rem;
            font-weight: 500;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            white-space: nowrap;
            transition: all 0.2s;
        }
        
        .active-filter-badge:hover {
            transform: translateY(-1px);
            box-shadow: 0 3px 8px rgba(52, 152, 219, 0.3);
        }
        
        /* Estilos para as legendas dos gráficos */
        .chart-legend {
            display: flex;
            flex-direction: column;
            gap: 8px;
            font-size: 0.85rem;
            margin-top: 10px;
            padding: 10px;
            background: rgba(255, 255, 255, 0.9);
            border-radius: 8px;
            border: 1px solid #e2e8f0;
            max-height: 200px;
            overflow-y: auto;
        }
        
        .legend-item {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 4px 0;
        }
        
        .legend-color {
            width: 12px;
            height: 12px;
            border-radius: 3px;
            display: inline-block;
            flex-shrink: 0;
        }
        
        .legend-text {
            color: #4a5568;
            font-size: 0.8rem;
        }
        
        /* Destaque para os selects com filtros aplicados */
        .filter-group select:not([multiple]) option:checked,
        .filter-group select[multiple] option:checked {
            background: linear-gradient(135deg, #3498db, #2980b9) !important;
            color: white !important;
            font-weight: bold;
        }
        
        /* Feedback visual para selects com filtros */
        .has-filters {
            border-color: #3498db !important;
            box-shadow: 0 0 0 2px rgba(52, 152, 219, 0.2) !important;
        }
        
        /* Estilos para container de legenda nas seções dos gráficos */
        .legend-container {
            margin-top: 15px;
            padding: 10px;
            background: #f8f9fa;
            border-radius: 8px;
            border-left: 4px solid #3498db;
        }
        
        .legend-container h6 {
            margin-bottom: 8px;
            color: #2c3e50;
            font-size: 0.9rem;
            font-weight: bold;
        }
        
        /* Estilos para os gráficos com legenda */
        .chart-with-legend {
            display: flex;
            flex-direction: column;
            height: 100%;
        }
        
        .chart-canvas-container {
            flex: 1;
            min-height: 200px;
            position: relative;
        }
        
        .chart-legend-container {
            margin-top: 10px;
            padding-top: 10px;
            border-top: 1px solid #e2e8f0;
        }
    `;
    document.head.appendChild(style);
});