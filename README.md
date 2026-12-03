# 몰입관 2.0 (구글 시트 버전)

- `app/` — 화면 코드 (jsDelivr 로 불러옴: `cdn.jsdelivr.net/gh/u2m-iksan/molipgwan-gas@<커밋>/app/`)
- `gas/Code.gs` — Apps Script 에 붙여넣는 서버 코드 (자동 생성 · 직접 고치지 말 것)
- `src/` — 서버 · 공용 엔진 원본, `tools/` — 생성 도구

## 만들기
```
python3 tools/schema.py <sql 폴더> tools/schema.json   # 표 구조 바뀌었을 때만
python3 tools/build.py                                  # src → gas/Code.gs
```

## Apps Script 에 올리기
1. 시트 → 확장 프로그램 → Apps Script → `Code.gs` 내용 전부 지우고 `gas/Code.gs` 붙여넣기 → 저장
2. 처음 한 번: 함수 `setup` 실행 → 권한 허용
3. 배포 → 배포 관리 → 연필 → 버전 '새 버전' → 배포 (새 배포를 누르면 링크가 바뀜)
4. 화면 코드만 바꿨을 때는 다시 배포할 필요 없음 (10분 안에 반영 · 바로 보려면 `refreshCode` 실행)

학생 정보는 시트에만 있고 이 저장소에는 없습니다.
