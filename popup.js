// Circuit Solver Helper - 主逻辑
class CircuitSolver {
    constructor() {
        this.canvas = null;
        this.currentMode = 'select';
        this.selectedObject = null;
        this.nodeCounter = 0;
        this.components = new Map();
        // 简单撤销栈（存储的是序列化后的字符串，避免对象被 Fabric 异步修改导致比较失效）
        this.history = [];
        this.isRestoring = false;

        this.wireStartPoint = null;
        this.tempWire = null;

        this.handleCanvasMouseDown = this.handleCanvasMouseDown.bind(this);
        this.handleCanvasMouseMove = this.handleCanvasMouseMove.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        
        this.init();
    }

    init() {
        this.initCanvas();
        this.bindEvents();
        this.loadTemplates();
        // 记录初始状态，便于第一次撤销
        this.saveHistory();
    }

    initCanvas() {
        // 初始化Fabric.js画布
        this.canvas = new fabric.Canvas('circuit-canvas', {
            isDrawingMode: false,
            selection: true,
            preserveObjectStacking: true
        });

        // 设置网格背景
        this.canvas.setBackgroundColor('#fafafa', this.canvas.renderAll.bind(this.canvas));

        // 选择事件监听
        this.canvas.on('selection:created', (e) => this.onObjectSelected(e));
        this.canvas.on('selection:updated', (e) => this.onObjectSelected(e));
        this.canvas.on('selection:cleared', (e) => this.onSelectionCleared(e));

        // 直线连线事件监听
        this.canvas.on('mouse:down', this.handleCanvasMouseDown);
        this.canvas.on('mouse:move', this.handleCanvasMouseMove);
        document.addEventListener('keydown', this.handleKeyDown);

        // 手写（自由连线）结束时，记录一次历史，用于撤销
        this.canvas.on('path:created', () => {
            this.saveHistory();
        });
    }

    bindEvents() {
        // 工具模式切换
        document.getElementById('select-mode').addEventListener('click', () => this.setMode('select'));
        document.getElementById('wire-mode').addEventListener('click', () => this.setMode('wire'));
        document.getElementById('wire-free-mode').addEventListener('click', () => this.setMode('wire-free'));
        
        // 添加元件按钮
        document.getElementById('add-resistor').addEventListener('click', () => this.addComponent('resistor'));
        document.getElementById('add-capacitor').addEventListener('click', () => this.addComponent('capacitor'));
        document.getElementById('add-inductor').addEventListener('click', () => this.addComponent('inductor'));
        document.getElementById('add-voltage').addEventListener('click', () => this.addComponent('voltage'));
        document.getElementById('add-ground').addEventListener('click', () => this.addComponent('ground'));

        // 控制按钮
        document.getElementById('undo-action').addEventListener('click', () => this.undo());
        document.getElementById('clear-all').addEventListener('click', () => this.clearCanvas());
        document.getElementById('zoom-in').addEventListener('click', () => this.zoom(1.2));
        document.getElementById('zoom-out').addEventListener('click', () => this.zoom(0.8));

        // 参数更新
        document.getElementById('update-properties').addEventListener('click', () => this.updateProperties());

        // 网表和仿真
        document.getElementById('generate-netlist').addEventListener('click', () => this.generateNetlist());
        document.getElementById('simulate').addEventListener('click', () => this.simulate());

        // 集成功能
        document.getElementById('copy-to-ai').addEventListener('click', () => this.copyToAI());
        document.getElementById('load-template').addEventListener('click', () => this.showTemplates());
    }

    setMode(mode) {
        this.currentMode = mode;
        const isFreeWire = mode === 'wire-free';
        this.canvas.isDrawingMode = isFreeWire;

        if (mode !== 'wire') {
            this.resetWireDrawing();
        }

        // 更新按钮状态
        document.querySelectorAll('.tool-btn').forEach(btn => btn.classList.remove('active'));
        const activeBtn = document.getElementById(`${mode}-mode`);
        if (activeBtn) activeBtn.classList.add('active');
    }

    addComponent(type) {
        let component;
        const position = { left: 100, top: 100 };

        switch(type) {
            case 'resistor':
                component = this.createResistor(position);
                break;
            case 'capacitor':
                component = this.createCapacitor(position);
                break;
            case 'inductor':
                component = this.createInductor(position);
                break;
            case 'voltage':
                component = this.createVoltageSource(position);
                break;
            case 'ground':
                component = this.createGround(position);
                break;
        }

        // 先为元件分配一个稳定的 componentId 并写入组件表，
        // 再把它加入画布并记录快照，确保历史中也包含正确的 ID
        const compId = this.components.size + 1;
        component.componentId = compId;
        this.components.set(compId, component);

        this.canvas.add(component);
        this.canvas.setActiveObject(component);

        // 添加元件完成后记录历史，便于单独撤销本次添加
        this.saveHistory();
    }

    createResistor(position) {
        const resistor = new fabric.Group([
            // 电阻符号：矩形主体 + 两端引线
            new fabric.Line([-20, 0, -10, 0], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Rect({ width: 20, height: 6, fill: 'white', stroke: 'black', left: -10, top: -3 }),
            new fabric.Line([10, 0, 20, 0], { stroke: 'black', strokeWidth: 2 }),
            // 可视化引脚小圆点，方便看出连线位置
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: -20,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            }),
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: 20,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            })
        ], {
            left: position.left,
            top: position.top,
            originX: 'center',
            originY: 'center',
            hasControls: true,
            hasBorders: true,
            lockUniScaling: true,
            lockRotation: true
        });

        resistor.set({
            componentType: 'resistor',
            value: '1k',
            name: `R${this.components.size + 1}`,
            node1: null,
            node2: null,
            // 相对于元件原点的两个引脚位置（左 / 右）
            pins: [
                { key: 'node1', dx: -20, dy: 0 },
                { key: 'node2', dx: 20, dy: 0 }
            ]
        });

        return resistor;
    }

    createCapacitor(position) {
        const capacitor = new fabric.Group([
            // 电容符号：两条平行线
            new fabric.Line([-15, -8, -15, 8], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([15, -8, 15, 8], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([-20, 0, -15, 0], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([15, 0, 20, 0], { stroke: 'black', strokeWidth: 2 }),
            // 引脚小圆点
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: -20,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            }),
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: 20,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            })
        ], {
            left: position.left,
            top: position.top,
            originX: 'center',
            originY: 'center',
            hasControls: true,
            hasBorders: true,
            lockRotation: true
        });

        capacitor.set({
            componentType: 'capacitor',
            value: '1u',
            name: `C${this.components.size + 1}`,
            node1: null,
            node2: null,
            pins: [
                { key: 'node1', dx: -20, dy: 0 },
                { key: 'node2', dx: 20, dy: 0 }
            ]
        });

        return capacitor;
    }

    // 类似实现其他元件的创建函数...
    createInductor(position) {
        // 电感符号实现（使用折线近似线圈，避免依赖 Fabric.js 中未必存在的 Arc 对象）
        const inductor = new fabric.Group([
            new fabric.Line([-20, 0, -15, 0], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Polyline([
                { x: -15, y: 0 },
                { x: -10, y: -8 },
                { x: -5, y: 8 },
                { x: 0, y: -8 },
                { x: 5, y: 8 },
                { x: 10, y: -8 },
                { x: 15, y: 0 }
            ], {
                stroke: 'black',
                strokeWidth: 2,
                fill: 'transparent'
            }),
            new fabric.Line([15, 0, 20, 0], { stroke: 'black', strokeWidth: 2 }),
            // 引脚小圆点
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: -20,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            }),
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: 20,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            })
        ], {
            left: position.left,
            top: position.top,
            originX: 'center',
            originY: 'center',
            hasControls: true,
            hasBorders: true,
            lockRotation: true
        });

        inductor.set({
            componentType: 'inductor',
            value: '1m',
            name: `L${this.components.size + 1}`,
            node1: null,
            node2: null,
            pins: [
                { key: 'node1', dx: -20, dy: 0 },
                { key: 'node2', dx: 20, dy: 0 }
            ]
        });

        return inductor;
    }

    createVoltageSource(position) {
        const voltage = new fabric.Group([
            new fabric.Line([-30, 0, -18, 0], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([18, 0, 30, 0], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Circle({ radius: 18, fill: 'white', stroke: 'black', strokeWidth: 2, left: -18, top: -18 }),
            new fabric.Circle({ radius: 12, fill: 'white', stroke: 'black', strokeWidth: 1.5, left: -12, top: -12 }),
            new fabric.Line([-6, -8, 6, -8], { stroke: 'black', strokeWidth: 1.5 }),
            new fabric.Line([0, -13, 0, -3], { stroke: 'black', strokeWidth: 1.5 }),
            new fabric.Line([-6, 8, 6, 8], { stroke: 'black', strokeWidth: 1.5 }),
            // 引脚小圆点
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: -30,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            }),
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: 30,
                top: 0,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            })
        ], {
            left: position.left,
            top: position.top,
            originX: 'center',
            originY: 'center',
            hasControls: true,
            hasBorders: true,
            lockUniScaling: true,
            lockRotation: true
        });

        voltage.set({
            componentType: 'voltage',
            value: '5V',
            name: `V${this.components.size + 1}` ,
            node1: null,
            node2: null,
            pins: [
                { key: 'node1', dx: -30, dy: 0 },
                { key: 'node2', dx: 30, dy: 0 }
            ]
        });

        return voltage;
    }

    createGround(position) {
        const ground = new fabric.Group([
            new fabric.Line([0, -20, 0, -5], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([-15, 0, 15, 0], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([-10, 5, 10, 5], { stroke: 'black', strokeWidth: 2 }),
            new fabric.Line([-5, 10, 5, 10], { stroke: 'black', strokeWidth: 2 }),
            // 引脚小圆点（接地点上方竖线顶端）
            new fabric.Circle({
                radius: 3,
                fill: '#007acc',
                stroke: 'white',
                strokeWidth: 1,
                left: 0,
                top: -20,
                originX: 'center',
                originY: 'center',
                selectable: false,
                evented: false
            })
        ], {
            left: position.left,
            top: position.top,
            originX: 'center',
            originY: 'center',
            hasControls: true,
            hasBorders: true,
            lockUniScaling: true,
            lockRotation: true
        });

        ground.set({
            componentType: 'ground',
            value: '0',
            name: `GND${this.components.size + 1}` ,
            node1: 0,
            node2: null,
            // 接地点上方竖线的顶端视为引脚
            pins: [
                { key: 'gnd', dx: 0, dy: -20 }
            ]
        });

        return ground;
    }

    handleCanvasMouseDown(event) {
        if (this.currentMode !== 'wire') return;

        const pointer = this.canvas.getPointer(event.e);
        if (!this.wireStartPoint) {
            this.startWireDrawing(pointer);
        } else {
            this.finishWireDrawing(pointer);
        }
    }

    handleCanvasMouseMove(event) {
        if (this.currentMode !== 'wire' || !this.wireStartPoint || !this.tempWire) return;

        const pointer = this.getSnappedPoint(this.canvas.getPointer(event.e));
        this.tempWire.set({ x2: pointer.x, y2: pointer.y });
        this.tempWire.setCoords();
        this.canvas.requestRenderAll();
    }

    handleKeyDown(event) {
        if (event.key === 'Escape') {
            this.resetWireDrawing();
        }
        // 快捷键撤销：Ctrl+Z / Cmd+Z
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
            this.undo();
        }
    }

    startWireDrawing(point) {
        this.wireStartPoint = { x: point.x, y: point.y };
        this.tempWire = new fabric.Line([point.x, point.y, point.x, point.y], {
            stroke: '#333',
            strokeWidth: 2,
            selectable: false,
            evented: false,
            strokeLineCap: 'round'
        });
        this.tempWire.set('type', 'line');
        this.canvas.add(this.tempWire);
    }

    finishWireDrawing(point) {
        if (!this.tempWire || !this.wireStartPoint) return;

        // 先对起点和终点做水平 / 垂直吸附
        const snappedStart = this.getSnappedPoint(this.wireStartPoint);
        const snappedEnd = this.getSnappedPoint(point);

        this.tempWire.set({
            x1: snappedStart.x,
            y1: snappedStart.y,
            x2: snappedEnd.x,
            y2: snappedEnd.y
        });

        // 计算线段长度，太短则视为误触
        const length = Math.hypot(snappedEnd.x - snappedStart.x, snappedEnd.y - snappedStart.y);
        if (length < 4) {
            this.canvas.remove(this.tempWire);
        } else {
            this.tempWire.setCoords();

            // 将两端尝试吸附到最近的元件引脚，并记录连接关系
            this.attachLineEndpoint(this.tempWire, 'start', snappedStart);
            this.attachLineEndpoint(this.tempWire, 'end', snappedEnd);

            // 直线绘制完成后记录历史，便于单独撤销这一条线
            this.saveHistory();
        }

        this.tempWire = null;
        this.wireStartPoint = null;
        this.canvas.requestRenderAll();
    }

    resetWireDrawing() {
        if (this.tempWire) {
            this.canvas.remove(this.tempWire);
            this.tempWire = null;
        }
        this.wireStartPoint = null;
    }

    // 计算某个元件所有引脚在画布中的绝对坐标
    getComponentPins(component) {
        if (!component.pins || !Array.isArray(component.pins)) return [];

        const angle = (component.angle || 0) * Math.PI / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        // 以元件“几何中心”为原点，和 pins 中 dx / dy 保持一致
        const center = component.getCenterPoint();
        const originX = center.x || 0;
        const originY = center.y || 0;

        return component.pins.map(pin => {
            const dx = pin.dx || 0;
            const dy = pin.dy || 0;
            const x = originX + dx * cos - dy * sin;
            const y = originY + dx * sin + dy * cos;
            return {
                key: pin.key,
                x,
                y
            };
        });
    }

    // 将线的一端吸附到最近的元件引脚，并在直线上记录连接关系
    attachLineEndpoint(line, end, point) {
        const isStart = end === 'start';
        const threshold = 20; // 像素内视为连接（适当放大，提升吸附感受）

        let nearest = null;
        let minDist = Infinity;

        this.components.forEach(component => {
            const pins = this.getComponentPins(component);
            pins.forEach(pin => {
                const dx = pin.x - point.x;
                const dy = pin.y - point.y;
                const dist = Math.hypot(dx, dy);
                if (dist < minDist && dist <= threshold) {
                    minDist = dist;
                    nearest = {
                        component,
                        pin
                    };
                }
            });
        });

        if (!nearest) {
            return; // 这端未接到任何元件，引脚，视为悬空
        }

        // 把线段端点坐标吸附到精确的引脚位置
        if (isStart) {
            line.set({ x1: nearest.pin.x, y1: nearest.pin.y });
        } else {
            line.set({ x2: nearest.pin.x, y2: nearest.pin.y });
        }
        line.setCoords();

        // 在直线上记录连接到哪个元件 / 哪个引脚
        const field = isStart ? 'startConnection' : 'endConnection';
        line[field] = {
            componentId: nearest.component.componentId,
            pinKey: nearest.pin.key
        };
    }

    // 保存当前画布状态到撤销栈
    saveHistory() {
        if (!this.canvas || this.isRestoring) return;
        try {
            const json = this.canvas.toJSON([
                'componentId',
                'componentType',
                'pins',
                'type',
                'value',
                'name',
                'node1',
                'node2',
                'startConnection',
                'endConnection'
            ]);
            // 将快照序列化为字符串，避免后续被 Fabric 的异步流程修改
            const serialized = JSON.stringify(json);
            const last = this.history[this.history.length - 1];
            // 避免连续存入完全相同的快照，导致第一次撤销“看起来没效果”
            if (last !== serialized) {
                this.history.push(serialized);
                // 简单限制栈大小，避免无限增长
                if (this.history.length > 50) {
                    this.history.shift();
                }
            }
        } catch (e) {
            console.warn('保存历史状态失败:', e);
        }
    }

    // 根据当前画布对象重建组件表
    rebuildComponentsMap() {
        this.components = new Map();
        const objects = this.canvas.getObjects() || [];
        objects.forEach(obj => {
            // 只把真正的“元件”（有 componentType 标记的对象）加入组件表；
            // 直线（type === 'line'）、自由连线（type === 'path'）等都跳过
            if (!obj.componentType) return;
            let id = obj.componentId;
            if (typeof id !== 'number') {
                id = this.components.size + 1;
                obj.componentId = id;
            }
            this.components.set(id, obj);
        });
    }

    // 撤回上一步操作
    undo() {
        // 至少需要两个快照：当前状态 + 上一个状态
        if (this.history.length < 2) return;
        // 丢弃当前快照，回到上一个
        this.history.pop();
        const serialized = this.history[this.history.length - 1];
        if (!serialized) return;
        const snapshot = JSON.parse(serialized);
        this.isRestoring = true;
        this.canvas.loadFromJSON(snapshot, () => {
            this.isRestoring = false;
            this.rebuildComponentsMap();
            this.canvas.requestRenderAll();
        });
    }

    getSnappedPoint(point) {
        // 取消强制水平/垂直吸附，让“直线模式”可以画任意方向的线段
        return point;
    }

    onObjectSelected(e) {
        this.selectedObject = e.selected[0];
        this.showPropertyPanel();
    }

    onSelectionCleared(e) {
        this.selectedObject = null;
        this.hidePropertyPanel();
    }

    showPropertyPanel() {
        const panel = document.getElementById('property-panel');
        // 仅对“元件”（而不是连线、自由画线）展示参数面板
        if (this.selectedObject && this.selectedObject.componentType) {
            document.getElementById('comp-value').value = this.selectedObject.get('value') || '';
            document.getElementById('comp-name').value = this.selectedObject.get('name') || '';
            panel.style.display = 'block';
        } else {
            panel.style.display = 'none';
        }
    }

    hidePropertyPanel() {
        document.getElementById('property-panel').style.display = 'none';
    }

    updateProperties() {
        if (this.selectedObject) {
            // 更新参数前的状态已经在历史中，更新完成后再记录一次，便于参数修改可撤销
            this.selectedObject.set({
                value: document.getElementById('comp-value').value,
                name: document.getElementById('comp-name').value
            });
            this.canvas.requestRenderAll();
            this.saveHistory();
        }
    }

    generateNetlist() {
        let netlist = [];
        netlist.push('* SPICE Netlist generated by Circuit Solver Helper');
        netlist.push('* ' + new Date().toLocaleString());
        netlist.push('');

        // 1. 收集所有元件（有 componentType 标记的对象）
        const components = this.canvas.getObjects().filter(obj => !!obj.componentType);

        // 2. 并查集，用于根据连线把引脚归并到同一节点
        class UnionFind {
            constructor() {
                this.parent = new Map();
            }
            find(x) {
                if (!this.parent.has(x)) {
                    this.parent.set(x, x);
                }
                let p = this.parent.get(x);
                if (p !== x) {
                    p = this.find(p);
                    this.parent.set(x, p);
                }
                return p;
            }
            union(a, b) {
                const ra = this.find(a);
                const rb = this.find(b);
                if (ra !== rb) {
                    this.parent.set(rb, ra);
                }
            }
        }

        const uf = new UnionFind();
        const pinKeyOf = (component, pinKey) => `C:${component.componentId}:${pinKey}`;

        // 3. 为所有带 pins 的元件注册引脚节点
        components.forEach(component => {
            if (component.pins && Array.isArray(component.pins)) {
                component.pins.forEach(pin => {
                    uf.find(pinKeyOf(component, pin.key));
                });
            }
        });

        // 4. 根据所有线段的连接关系，将对应引脚 union 在一起
        const lines = this.canvas.getObjects().filter(obj => obj.get('type') === 'line');
        lines.forEach(line => {
            const start = line.startConnection;
            const end = line.endConnection;
            if (start && end) {
                const compA = this.components.get(start.componentId);
                const compB = this.components.get(end.componentId);
                if (compA && compB) {
                    uf.union(
                        pinKeyOf(compA, start.pinKey),
                        pinKeyOf(compB, end.pinKey)
                    );
                }
            }
        });

        // 5. 为每个连通分量分配节点号：包含接地引脚的分量为 0，其余从 1 开始
        const rootToNode = new Map();
        let nextNode = 1;

        components.forEach(component => {
            if (!component.pins || !Array.isArray(component.pins)) return;
            component.pins.forEach(pin => {
                const key = pinKeyOf(component, pin.key);
                const root = uf.find(key);
                if (!rootToNode.has(root)) {
                    if (component.componentType === 'ground') {
                        rootToNode.set(root, 0); // 接地分量固定为 0 节点
                    } else {
                        rootToNode.set(root, nextNode++);
                    }
                }
                const nodeNum = rootToNode.get(root);
                // 将计算得到的节点号回写到元件对象上，后面生成网表用
                if (pin.key === 'node1') {
                    component.node1 = nodeNum;
                } else if (pin.key === 'node2') {
                    component.node2 = nodeNum;
                } else if (pin.key === 'gnd') {
                    component.node1 = nodeNum;
                }
            });
        });

        // 6. 兜底：若还有未分配节点的元件，引脚各自给一个新节点，避免生成不合法网表
        components.forEach(component => {
            const t = component.componentType;
            if (t === 'ground') {
                if (typeof component.node1 !== 'number') {
                    component.node1 = 0;
                }
                return;
            }
            if (typeof component.node1 !== 'number') {
                component.node1 = nextNode++;
            }
            if (typeof component.node2 !== 'number') {
                component.node2 = nextNode++;
            }
        });

        // 7. 按元件类型输出 SPICE 语句
        components.forEach((obj, index) => {
            const type = obj.componentType;
            const name = obj.get('name') || `${type[0].toUpperCase()}${index + 1}`;
            const value = obj.get('value') || '1k';
            let spiceLine = '';

            switch (type) {
                case 'resistor':
                case 'capacitor':
                case 'inductor':
                    spiceLine = `${name} ${obj.node1} ${obj.node2} ${value}`;
                    break;
                case 'voltage':
                    spiceLine = `${name} ${obj.node1} ${obj.node2} DC ${value}`;
                    break;
                case 'ground':
                    // ground 元件只用于在画布上表示接地点，本身不生成实际 SPICE 元件行
                    // 否则类似 "GND1 0 0" 会被 NGSPICE 解析为 G 元件（电压控制电流源），导致网表错误
                    spiceLine = '';
                    break;
            }

            if (spiceLine) netlist.push(spiceLine);
        });

        // 添加分析指令
        const analysisType = document.getElementById('analysis-type').value;
        switch(analysisType) {
            case 'op':
                netlist.push('.OP');
                break;
            case 'dc':
                netlist.push('.DC V1 0 10 0.1');
                break;
            case 'ac':
                netlist.push('.AC DEC 10 1 1Meg');
                break;
            case 'tran':
                netlist.push('.TRAN 1u 1m');
                break;
        }

        netlist.push('.END');

        document.getElementById('netlist-output').value = netlist.join('\n');
    }

    async simulate() {
        const netlist = document.getElementById('netlist-output').value;
        const resultArea = document.getElementById('simulation-result');
        
        if (!netlist.trim()) {
            resultArea.textContent = '错误：请先生成SPICE网表';
            return;
        }

        resultArea.textContent = '仿真中...';

        try {
            // 默认使用远程后端（你已经确认 123.56.101.18:3000/health 是正常的）
            // 如需改成本地，请把下面 URL 改回 http://localhost:3000/simulate
            const response = await fetch('http://123.56.101.18:3000/simulate', {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: netlist
            });

            const text = await response.text();

            if (!response.ok) {
                // 将后端返回的具体错误信息展示出来，便于诊断（例如 NGSPICE 解析失败）
                resultArea.textContent =
                    `仿真失败 (HTTP ${response.status})\n\n` +
                    `服务器返回：\n${text || '[无详细错误信息]'}\n\n` +
                    `请确保：\n1. 本地后端服务器正在运行 (端口3000)\n2. 已正确安装并配置 NGSPICE（已加入系统 PATH）`;
                return;
            }

            resultArea.textContent = text;
        } catch (error) {
            // 网络错误 / 浏览器无法连接到后端等情况
            resultArea.textContent =
                `仿真失败: ${error.message}\n\n` +
                `请确保：\n1. 本地后端服务器正在运行 (端口3000)\n2. 已正确安装并配置 NGSPICE（已加入系统 PATH）`;
        }
    }

    async copyToAI() {
        const netlist = document.getElementById('netlist-output').value;
        const result = document.getElementById('simulation-result').textContent;
        
        const textToCopy = `电路分析结果：\n\nSPICE网表：\n${netlist}\n\n仿真结果：\n${result}`;

        try {
            await navigator.clipboard.writeText(textToCopy);
            alert('结果已复制到剪贴板！可以粘贴到AI对话中了。');
        } catch (error) {
            console.error('复制失败:', error);
        }
    }

    clearCanvas() {
        if (confirm('确定要清空画布吗？')) {
            this.canvas.clear();
            this.components.clear();
            this.nodeCounter = 0;
            document.getElementById('netlist-output').value = '';
            document.getElementById('simulation-result').textContent = '';

            // 清空操作完成后记录一次历史，便于将“清空画布”作为一个独立的撤销步骤
            this.saveHistory();
        }
    }

    zoom(factor) {
        const zoom = this.canvas.getZoom();
        this.canvas.setZoom(zoom * factor);
    }

    loadTemplates() {
        // 预置电路模板
        this.templates = {
            'voltageDivider': {
                name: '电阻分压器',
                components: [
                    // 可以预置常用电路
                ]
            }
        };
    }

    showTemplates() {
        // 显示电路模板选择对话框
        alert('模板功能待实现...');
    }
}

// 初始化应用
document.addEventListener('DOMContentLoaded', () => {
    new CircuitSolver();
});
