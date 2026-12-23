// Replaces the embedded manifest of each given .exe with one that switches it to UTF-8.
// collect2, ld and as are built without it and cannot find files under a non-ASCII install path.
#include <windows.h>
#include <cstdio>
#include <vector>

static const char MANIFEST[] =
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
    "<assembly manifestVersion=\"1.0\" xmlns=\"urn:schemas-microsoft-com:asm.v1\">"
    "<trustInfo xmlns=\"urn:schemas-microsoft-com:asm.v3\"><security><requestedPrivileges>"
    "<requestedExecutionLevel level=\"asInvoker\"/></requestedPrivileges></security></trustInfo>"
    "<compatibility xmlns=\"urn:schemas-microsoft-com:compatibility.v1\"><application>"
    "<supportedOS Id=\"{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}\"/></application></compatibility>"
    "<application xmlns=\"urn:schemas-microsoft-com:asm.v3\"><windowsSettings>"
    "<activeCodePage xmlns=\"http://schemas.microsoft.com/SMI/2019/WindowsSettings\">UTF-8</activeCodePage>"
    "</windowsSettings></application></assembly>";

static BOOL CALLBACK addLang(HMODULE, LPCWSTR, LPCWSTR, WORD lang, LONG_PTR p) {
    ((std::vector<WORD>*)p)->push_back(lang);
    return TRUE;
}

int wmain(int argc, wchar_t** argv) {
    for (int i = 1; i < argc; i++) {
        std::vector<WORD> langs;
        HMODULE m = LoadLibraryExW(argv[i], nullptr, LOAD_LIBRARY_AS_DATAFILE);
        if (m) {
            EnumResourceLanguagesW(m, RT_MANIFEST, MAKEINTRESOURCEW(1), addLang, (LONG_PTR)&langs);
            FreeLibrary(m);
        }
        HANDLE h = BeginUpdateResourceW(argv[i], FALSE);
        bool ok = h != nullptr;
        for (WORD l : langs) ok = ok && UpdateResourceW(h, RT_MANIFEST, MAKEINTRESOURCEW(1), l, nullptr, 0);
        ok = ok && UpdateResourceW(h, RT_MANIFEST, MAKEINTRESOURCEW(1), 0, (void*)MANIFEST, sizeof MANIFEST - 1);
        ok = ok && EndUpdateResourceW(h, FALSE);
        if (!ok) { fwprintf(stderr, L"%ls: error %lu\n", argv[i], GetLastError()); return 1; }
    }
    return 0;
}
