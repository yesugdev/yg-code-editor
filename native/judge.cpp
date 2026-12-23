// Runs a contestant program inside a Windows job object and reports time and memory.
//   judge run <exe> <cwd> <in> <out> <err> <timeMs> <memMB>   -> one JSON line on stdout
//   judge console <exe> <cwd>                                 -> interactive console window
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <conio.h>
#include <cstdio>
#include <string>
#include <vector>
using namespace std;

static HANDLE makeJob(SIZE_T memBytes) {
    HANDLE job = CreateJobObjectW(nullptr, nullptr);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION li{};
    li.BasicLimitInformation.LimitFlags =
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    if (memBytes) {
        li.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_JOB_MEMORY;
        li.JobMemoryLimit = memBytes;
    }
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, &li, sizeof li);
    return job;
}

static bool launch(const wchar_t* exe, const wchar_t* cwd, HANDLE in, HANDLE out, HANDLE err,
                   HANDLE job, DWORD flags, PROCESS_INFORMATION& pi) {
    // The program is born inside the job and inherits only its own three handles. If the judge is killed at
    // any moment, nothing is left behind and nothing keeps the editor's pipe open.
    HANDLE handles[3];
    DWORD count = 0;
    for (HANDLE h : {in, out, err}) {
        bool known = false;
        for (DWORD i = 0; i < count; i++) known |= handles[i] == h;
        if (!known) handles[count++] = h;
    }
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(nullptr, 2, 0, &size);
    vector<char> buffer(size);
    auto attrs = (LPPROC_THREAD_ATTRIBUTE_LIST)buffer.data();
    if (!InitializeProcThreadAttributeList(attrs, 2, 0, &size) ||
        !UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, &job, sizeof job, nullptr, nullptr) ||
        !UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles, count * sizeof(HANDLE), nullptr, nullptr))
        return false;
    STARTUPINFOEXW si{};
    si.StartupInfo.cb = sizeof si;
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = in; si.StartupInfo.hStdOutput = out; si.StartupInfo.hStdError = err;
    si.lpAttributeList = attrs;
    wstring cmd = L"\"" + wstring(exe) + L"\"";
    return CreateProcessW(exe, cmd.data(), nullptr, nullptr, TRUE, EXTENDED_STARTUPINFO_PRESENT | flags,
                          nullptr, cwd, &si.StartupInfo, &pi);
}

static HANDLE openFile(const wchar_t* p, DWORD access, DWORD mode) {
    SECURITY_ATTRIBUTES sa{sizeof sa, nullptr, TRUE};
    return CreateFileW(p, access, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, mode, FILE_ATTRIBUTE_NORMAL, nullptr);
}

static double cpuMs(HANDLE job) {
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION a{};
    QueryInformationJobObject(job, JobObjectBasicAccountingInformation, &a, sizeof a, nullptr);
    return (a.TotalUserTime.QuadPart + a.TotalKernelTime.QuadPart) / 1e4;
}

static int runTest(wchar_t** a) {
    const double limit = _wtof(a[7]);
    const SIZE_T mem = (SIZE_T)_wtoi64(a[8]) << 20;
    HANDLE in = openFile(a[4], GENERIC_READ, OPEN_EXISTING);
    HANDLE out = openFile(a[5], GENERIC_WRITE, CREATE_ALWAYS);
    HANDLE err = openFile(a[6], GENERIC_WRITE, CREATE_ALWAYS);
    HANDLE job = makeJob(mem);
    PROCESS_INFORMATION pi{};
    if (!launch(a[2], a[3], in, out, err, job, CREATE_NO_WINDOW, pi)) {
        printf("{\"status\":\"error\",\"code\":%lu}\n", GetLastError());
        return 0;
    }
    const ULONGLONG t0 = GetTickCount64();
    const LONGLONG maxOut = 64LL << 20;
    const char* status = "ok";
    while (WaitForSingleObject(pi.hProcess, 5) == WAIT_TIMEOUT) {
        LARGE_INTEGER so{}, se{};
        GetFileSizeEx(out, &so); GetFileSizeEx(err, &se);
        if (cpuMs(job) > limit) status = "tle";
        else if (GetTickCount64() - t0 > limit * 2 + 2000) status = "idle";  // sleeping or waiting forever
        else if (so.QuadPart > maxOut || se.QuadPart > maxOut) status = "ole";
        else continue;
        break;
    }
    if (*status != 'o' || status[1] != 'k') {
        TerminateJobObject(job, 1);
        WaitForSingleObject(pi.hProcess, 5000);
    }
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    const double ms = cpuMs(job);
    if (string(status) == "ok" && ms > limit) status = "tle";
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION li{};
    QueryInformationJobObject(job, JobObjectExtendedLimitInformation, &li, sizeof li, nullptr);
    printf("{\"status\":\"%s\",\"code\":%lu,\"ms\":%.0f,\"kb\":%llu}\n", status, code, ms,
           (unsigned long long)(li.PeakJobMemoryUsed >> 10));
    return 0;
}

// The editor writes one byte to our stdin when this console should give way to a new one.
// Exiting with 0 (rather than being killed) lets every terminal host close the window.
static HANDLE consoleJob, consoleProgram;

static DWORD WINAPI waitForClose(void* pipe) {
    char c;
    DWORD n = 0;
    if (ReadFile(pipe, &c, 1, &n, nullptr) && n) {
        // Wait until the program is really gone, so the editor never has two of them running.
        if (consoleJob) TerminateJobObject(consoleJob, 1);
        if (consoleProgram) WaitForSingleObject(consoleProgram, 1000);
        ExitProcess(0);
    }
    return 0;
}

static int runConsole(wchar_t** a) {
    CloseHandle(CreateThread(nullptr, 0, waitForClose, GetStdHandle(STD_INPUT_HANDLE), 0, nullptr));
    if (!GetConsoleWindow()) AllocConsole();
    SetConsoleOutputCP(CP_UTF8);
    SetConsoleCP(CP_UTF8);
    SetConsoleTitleW(L"Yesug Code");
    HANDLE in = openFile(L"CONIN$", GENERIC_READ | GENERIC_WRITE, OPEN_EXISTING);
    HANDLE out = openFile(L"CONOUT$", GENERIC_READ | GENERIC_WRITE, OPEN_EXISTING);
    HANDLE job = consoleJob = makeJob(0);
    PROCESS_INFORMATION pi{};
    wchar_t msg[200];
    if (launch(a[2], a[3], in, out, out, job, 0, pi)) {
        consoleProgram = pi.hProcess;
        WaitForSingleObject(pi.hProcess, INFINITE);
        DWORD code = 0;
        GetExitCodeProcess(pi.hProcess, &code);
        swprintf(msg, 200, L"\r\n\r\n[Дууслаа. Код: %d, CPU: %.0f мс. Хаахын тулд дурын товч дарна уу]", (int)code, cpuMs(job));
    } else {
        swprintf(msg, 200, L"[Програм эхэлсэнгүй. Windows алдаа %lu]", GetLastError());
    }
    DWORD n;
    WriteConsoleW(out, msg, wcslen(msg), &n, nullptr);
    SetStdHandle(STD_INPUT_HANDLE, in);
    FlushConsoleInputBuffer(in);
    _getwch();
    return 0;
}

int wmain(int argc, wchar_t** argv) {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    if (argc == 9 && !wcscmp(argv[1], L"run")) return runTest(argv);
    if (argc == 4 && !wcscmp(argv[1], L"console")) return runConsole(argv);
    return 2;
}
