# Proposal

## Why

Сейчас весь OpenSpec-воркфлоу (propose → review-замечания → apply → archive) ведётся вручную из IDE: хозяин репозитория сам запускает `/opsx:*`-команды, сам коммитит артефакты и сам архивирует чанж после мержа. Нужно перенести этот цикл в GitHub так, чтобы управление шло через issues и комментарии, агент Qoder генерил артефакты и код в отдельном PR, а архивирование происходило автоматически при слиянии — при этом запускаясь только по действиям хозяина репозитория.

## What Changes

- Появит новый GitHub Actions-воркфлоу на базе `QoderAI/qoder-action` (пин конкретной версии экшена и `qodercli_version`), который поднимает Qoder CLI прямо в раннере.
- Все вызовы Qoder-агента явно фиксируют модель через `--model` (единая переменная воркфлоу), сейчас — тир `Efficient` (~0.3x кредитов); значение меняется в одном месте и переопределяется при ручном запуске.
- Все ветки воркфлоу гейтятся по хозяину репозитория: задача выполняется только если событие создал `author_association == 'OWNER'` (создание/лейбл issue, комментарий). Для чужих действий — early-exit без расхода кредитов.
- Пропозал как отдельный PR: навешивание лейбла `openspec:propose` на issue заставляет агента прочитать заголовок+тело issue, выполнить `/opsx:propose`, создать чанж в `openspec/changes/<name>/` и открыть PR с артефактами (`proposal.md`, `specs/`, `design.md`, `tasks.md`).
- Правка артефактов по комментариям: комментарий вида `/qoder update <замечание>` в этом issue заставляет агента модифицировать спеки/код-артефакты чанжа (через `/opsx:update`) и закоммитить результат в head-ветку того же PR.
- Генерация реализации по команде: комментарий вида `/qoder apply` в любой момент заставляет агента выполнить `/opsx:apply` для чанжа этого issue, учитывая тело issue и все комментарии, и закоммитить реализацию в PR.
- Архив по мержу: при слиянии связанного PR в `main` агент выполняет архивирование чанжа (перенос в `openspec/changes/archive/` + синк дельт в `openspec/specs/`) и пушит результат прямым коммитом в `main` с `[skip ci]`.
- Появится инструкция по настройке: установка GitHub App `qoderai`, secret `QODER_PERSONAL_ACCESS_TOKEN`, права воркфлоу, создание лейбла `openspec:propose`, требования к branch protection для push агента, примеры команд.

## Capabilities

### New Capabilities

- `openspec-github-automation`: поведение GitHub Actions-автоматизации OpenSpec-цикла — гейт по хозяину репозитория, маппинг событий issue/комментариев/мержа в команды Qoder-агента, создание и обновление PR с артефактами и реализацией, архивирование чанжа по мержу, и требования к конфигурации.

### Modified Capabilities

<!-- Нет существующих спеков, чьи требования меняются: это новый DevOps-воркфлоу,
     не затрагивающий продуктовые capabilities (api-key-login, mock-bot-console и т.п.). -->

## Impact

- Новые файлы: `.github/workflows/openspec-qoder.yml`, инструкция `docs/openspec-github-actions.md`, запись в `README.md`.
- Зависимости CI: `QoderAI/qoder-action@v0` + пин `qodercli_version`; npm-пакет `@fission-ai/openspec` на раннере; `gh` CLI (уже есть на `ubuntu-latest`).
- Секреты и права: GitHub secret `QODER_PERSONAL_ACCESS_TOKEN`; разрешения воркфлоу `contents: write`, `issues: write`, `pull-requests: write`, `id-token: write`.
- Модель агента: фиксированный тир `Efficient` (`qodercli --model efficient`) через вход `flags` экшена; смена — в одной константе воркфлоу.
- External service: GitHub App `qoderai` должен быть установлен на репозиторий с правами на запись.
- рисок: расходы на Qoder-кредиты (митигируются гейтом по OWNER и лимитом по размеру); прямой push в `main` требует исключения в branch protection.
