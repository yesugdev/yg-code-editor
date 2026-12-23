# Yesug Code

C++ competitive programming-д зориулсан Windows editor. GCC 16.2 дотор нь багтсан, өөр юм суулгах шаардлагагүй.

## Товчлуур

| Товч | Үйлдэл |
| --- | --- |
| F5 эсвэл Ctrl+Enter | Compile хийж бүх тестийг ажиллуулах |
| Ctrl+Shift+Enter | Зөвхөн сонгосон тестийг ажиллуулах |
| Shift+F5 | Зогсоох |
| F11 (эсвэл F6) | Compile хийж консол цонхонд ажиллуулах. Дахин дарвал өмнөх консол хаагдаж, шинэ нь нээгдэнэ |
| Ctrl+N, Ctrl+O, Ctrl+W | Шинэ файл, нээх, хаах |
| Ctrl+T | Тест нэмэх |
| Ctrl+Tab | Дараагийн файл |
| Ctrl+B | Файлын самбар |
| Ctrl+, | Тохиргоо |

Файл автоматаар хадгалагдана. "Алдаа хайх" горим массивын хил хэтрэлт, тооны халилтыг барина.
Snippet: `fori`, `forr`, `fora`, `vin`, `binsearch`, `dsu`, `segtree`, `fenwick`, `dijkstra`, `sieve`, `modpow`, `ordset`.

## Хөгжүүлэх

```
npm install
npm run compiler   # GCC-г татаж, SHA-256 шалгаад compiler/ хавтаст бэлтгэнэ (нэг удаа)
npm start          # аппыг ажиллуулах
npm test           # compile, judge болон аппын тест
npm run dist       # release/ хавтаст installer үүсгэх
```

- `src/main.js`: цонх, файл, тохиргоо
- `src/runner.js`: compile хийх, тест шалгах
- `native/judge.cpp`: хугацаа, санах ойн хязгаартай ажиллуулагч
- `src/ui/`: интерфейс
"# yg-code-editor" 
