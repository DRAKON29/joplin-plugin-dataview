# Надёжный перезапуск Joplin Desktop (Windows) без «второго Джоплина».
#
# Почему нужен: закрытие окна НЕ завершает процесс (трей); ретраи запуска
# на догорающем старом инстансе дают «молча не стартовал» или ДВА инстанса
# (гонка за single-instance сокет профиля). Этот скрипт строго сериализует:
# убить всё → дождаться 0 → пауза на освобождение сокета → запустить ОДИН
# раз → дождаться появления процессов (до 45с). Никогда не запускает
# второй инстанс поверх живого.
#
# Использование: powershell -File scripts\restart-joplin.ps1

$ErrorActionPreference = 'SilentlyContinue'

function Wait-ProcessesZero {
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        if ((Get-Process -Name Joplin -ErrorAction SilentlyContinue | Measure-Object).Count -eq 0) { return $true }
    }
    return $false
}

function Stop-All {
    Stop-Process -Name Joplin -Force -ErrorAction SilentlyContinue
    if (-not (Wait-ProcessesZero)) {
        Stop-Process -Name Joplin -Force -ErrorAction SilentlyContinue
        Wait-ProcessesZero | Out-Null
    }
    # Пауза на освобождение single-instance сокета профиля — без неё
    # следующий запуск может молча не подняться.
    Start-Sleep -Seconds 5
}

# 1. Убить всё живое.
Stop-All

# 2. Запустить ровно один инстанс; считать успешным появление процессов.
$started = $false
for ($attempt = 1; $attempt -le 3; $attempt++) {
    Start-Process -FilePath "$env:LOCALAPPDATA\Programs\Joplin\Joplin.exe"
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Milliseconds 500
        if ((Get-Process -Name Joplin -ErrorAction SilentlyContinue | Measure-Object).Count -gt 0) {
            $started = $true
            break
        }
    }
    if ($started) { Write-Output "attempt $attempt -> running"; break }
    # Не поднялся: всё убить и повторить с нуля.
    Stop-Process -Name Joplin -Force -ErrorAction SilentlyContinue
    Stop-All
}
if (-not $started) { Write-Output 'FAILED: Joplin не запустился'; exit 1 }

# 3. Дать плагинам стартануть.
Start-Sleep -Seconds 15
Write-Output 'OK'
