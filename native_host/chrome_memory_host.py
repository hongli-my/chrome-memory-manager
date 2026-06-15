#!/usr/bin/env python3
"""Chrome Memory Manager - Native Messaging Host
通过 ps 命令获取 Chrome 进程内存，与系统监控 (Lemon/Activity Monitor) 口径一致
"""
import sys
import json
import subprocess
import struct
import threading

def get_chrome_processes():
    """获取所有 Chrome 进程的 RSS 内存"""
    try:
        result = subprocess.run(
            ['ps', '-eo', 'pid,rss,args'],
            capture_output=True, timeout=5
        )
        # 用 replace 忽略不可解码字节
        output = result.stdout.decode('utf-8', errors='replace')
        processes = []
        total_rss = 0

        for line in output.strip().split('\n')[1:]:
            parts = line.strip().split(None, 2)
            if len(parts) < 2:
                continue

            pid = int(parts[0])
            rss_kb = int(parts[1])
            args = parts[2] if len(parts) > 2 else ''

            # 只统计 Chrome 进程
            if 'Google Chrome' not in args:
                continue

            # 识别进程类型
            proc_type = 'other'
            if '--type=gpu-process' in args:
                proc_type = 'gpu'
            elif '--type=renderer' in args:
                proc_type = 'renderer'
            elif '--type=extension' in args or '--extension-process' in args:
                proc_type = 'extension'
            elif '--type=utility' in args:
                proc_type = 'utility'
            elif '--type=network' in args:
                proc_type = 'network'
            elif '--type=' not in args:
                proc_type = 'browser'

            processes.append({
                'pid': pid,
                'rssKB': rss_kb,
                'type': proc_type,
                'args': args
            })
            total_rss += rss_kb

        # 按 RSS 降序
        processes.sort(key=lambda p: p['rssKB'], reverse=True)

        return {
            'processes': processes,
            'totalRSS_KB': total_rss,
            'processCount': len(processes)
        }
    except Exception as e:
        return {'error': str(e)}

def get_system_memory():
    """获取系统内存信息 (macOS)"""
    try:
        # 用 vm_stat 获取内存
        result = subprocess.run(['vm_stat'], capture_output=True, text=True, timeout=5)
        page_size = 16384  # Apple Silicon 默认 16KB
        lines = result.stdout.strip().split('\n')

        pages_free = 0
        pages_active = 0
        pages_inactive = 0
        pages_wired = 0
        pages_compressed = 0

        for line in lines:
            if 'Pages free' in line:
                pages_free = int(line.split(':')[1].strip().rstrip('.'))
            elif 'Pages active' in line:
                pages_active = int(line.split(':')[1].strip().rstrip('.'))
            elif 'Pages inactive' in line:
                pages_inactive = int(line.split(':')[1].strip().rstrip('.'))
            elif 'Pages wired down' in line:
                pages_wired = int(line.split(':')[1].strip().rstrip('.'))
            elif 'Pages occupied by compressor' in line:
                pages_compressed = int(line.split(':')[1].strip().rstrip('.'))

        total_pages = pages_free + pages_active + pages_inactive + pages_wired + pages_compressed
        total_bytes = total_pages * page_size
        used_bytes = (pages_active + pages_wired + pages_compressed) * page_size
        available_bytes = (pages_free + pages_inactive) * page_size

        # 用 sysctl 确认总内存
        try:
            hw_result = subprocess.run(['sysctl', '-n', 'hw.memsize'], capture_output=True, text=True, timeout=3)
            total_bytes = int(hw_result.stdout.strip())
        except:
            pass

        return {
            'totalMB': round(total_bytes / 1024 / 1024),
            'usedMB': round(used_bytes / 1024 / 1024),
            'availableMB': round(available_bytes / 1024 / 1024)
        }
    except Exception as e:
        return {'error': str(e)}

def get_renderer_tab_map():
    """获取渲染进程对应的标签页 URL (通过 lsof 获取)"""
    # 这个信息由扩展的 chrome.tabs API 补充，这里不重复
    return {}

def read_message():
    """读取 Native Messaging 标准输入"""
    raw_length = sys.stdin.buffer.read(4)
    if len(raw_length) == 0:
        sys.exit(0)
    message_length = struct.unpack('=I', raw_length)[0]
    message = sys.stdin.buffer.read(message_length).decode('utf-8')
    return json.loads(message)

def send_message(message):
    """发送 Native Messaging 标准输出"""
    encoded = json.dumps(message).encode('utf-8')
    sys.stdout.buffer.write(struct.pack('=I', len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()

def main():
    while True:
        try:
            msg = read_message()
        except:
            break

        action = msg.get('action', '')

        if action == 'getProcessInfo':
            send_message(get_chrome_processes())
        elif action == 'getSystemMemory':
            send_message(get_system_memory())
        elif action == 'getAll':
            # 并行执行 ps 和 vm_stat，减少总耗时
            chrome_result = [None]
            system_result = [None]
            def run_chrome():
                chrome_result[0] = get_chrome_processes()
            def run_system():
                system_result[0] = get_system_memory()
            t1 = threading.Thread(target=run_chrome)
            t2 = threading.Thread(target=run_system)
            t1.start(); t2.start()
            t1.join(); t2.join()
            send_message({
                'chrome': chrome_result[0],
                'system': system_result[0]
            })
        else:
            send_message({'error': 'Unknown action: ' + action})

if __name__ == '__main__':
    main()
