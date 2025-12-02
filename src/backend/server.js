const express = require('express');
const { spawn } = require('child_process');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;

// 中间件
app.use(cors());
app.use(express.text({ type: 'text/plain' }));

// 仿真端点
app.post('/simulate', async (req, res) => {
    try {
        const netlist = req.body;
        
        if (!netlist || netlist.trim().length === 0) {
            return res.status(400).send('错误：网表内容为空');
        }

        // 创建临时文件
        const tempDir = path.join(__dirname, 'temp');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir);
        }

        const timestamp = Date.now();
        const netlistPath = path.join(tempDir, `circuit_${timestamp}.cir`);

        // 写入网表文件（追加一些通用选项，避免交互）
        // 如果用户自己已经在网表中写了 .option / .control，这里不会影响它们的生效
        const enhancedNetlist =
            netlist.trimEnd() +
            '\n\n* ----- auto options by backend -----\n' +
            '.option noask\n' +
            '* -----------------------------------\n';

        fs.writeFileSync(netlistPath, enhancedNetlist);

        console.log(`开始仿真: ${netlistPath}`);

        // 调用 NGSPICE
        // 这里仅依赖 stdout / stderr，不再使用二进制 RAW 文件，避免跨平台编码问题
        const ngspice = spawn('ngspice', ['-b', netlistPath]);

        let stdout = '';
        let stderr = '';
        let responded = false;

        ngspice.stdout.on('data', (data) => {
            stdout += data.toString();
        });

        ngspice.stderr.on('data', (data) => {
            stderr += data.toString();
        });

        ngspice.on('error', (err) => {
            if (responded) return;
            responded = true;

            console.error('启动 NGSPICE 进程失败:', err);

            try {
                if (fs.existsSync(netlistPath)) fs.unlinkSync(netlistPath);
            } catch (e) {
                console.warn('清理网表文件失败:', e);
            }

            res.status(500).send(
                `无法启动 NGSPICE 进程，请检查是否已安装并配置到系统 PATH。\n\n` +
                `详细错误：${err.message || String(err)}`
            );
        });

        ngspice.on('close', (code) => {
            if (responded) return;
            responded = true;
            // 清理临时文件
            try {
                if (fs.existsSync(netlistPath)) fs.unlinkSync(netlistPath);
            } catch (e) {
                console.warn('清理网表文件失败:', e);
            }

            if (code === 0) {
                // 成功：直接把 stdout / stderr 返回给前端，方便用户查看
                res.send(
                    `仿真成功！\n\n` +
                    `NGSPICE 标准输出：\n${stdout || '[无输出]'}\n\n` +
                    (stderr ? `NGSPICE 错误输出（可能为警告）：\n${stderr}` : '')
                );
            } else {
                res.status(500).send(
                    `仿真失败 (NGSPICE 退出代码: ${code})\n\n` +
                    `NGSPICE 错误输出：\n${stderr || '[空]'}\n\n` +
                    `NGSPICE 标准输出：\n${stdout || '[空]'}`
                );
            }
        });

        // 设置超时（30秒）
        setTimeout(() => {
            if (responded) return;
            responded = true;

            if (!ngspice.killed) {
                ngspice.kill();
            }
            res.status(504).send('仿真超时（30秒）');
        }, 30000);

    } catch (error) {
        console.error('服务器错误:', error);
        res.status(500).send(`服务器内部错误: ${error.message}`);
    }
});

// 健康检查端点
app.get('/health', (req, res) => {
    res.json({ status: 'ok', message: 'Circuit Solver Helper后端服务运行正常' });
});

// 启动服务器
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🔌 Circuit Solver Helper后端服务运行在 http://0.0.0.0:${PORT}`);
    console.log(`✅ 健康检查: http://localhost:${PORT}/health`);
});

module.exports = app;
