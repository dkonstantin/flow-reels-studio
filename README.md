# Поток контента · Flow Reels

Локальная студия для коротких вертикальных видео. Создавайте ролики из текста или готовой озвучки, утверждайте голос и черновик, а затем экспортируйте MP4 для Instagram Reels, TikTok и YouTube Shorts.

[Быстрый старт](#быстрый-старт) · [Интерфейс](#интерфейс) · [Лицензия](#лицензия)

![Мастер оформления Flow Reels с предпросмотром вертикального видео](docs/screenshots/style.jpg)

## Что умеет студия

- **Озвучка.** Загрузите свою запись или выберите Lumean либо ElevenLabs. Студия отдельно покажет основную дорожку и заполненные концовки для утверждения.
- **Оформление.** Выберите карточки Bento или этапы Rail, настройте цвета и субтитры, сохраните стиль как пресет. Для 2D-персонажа можно загрузить четыре позы и проверить липсинк.
- **GIF и обложки.** Загрузите свои файлы или подключите автоматическую генерацию через Kie.ai.
- **Согласование.** Откройте черновик, отметьте нужные кадры, поправьте текст плашек и кадрирование GIF.

## Быстрый старт

**Через Codex** отправьте в чат:

> Склонируй `https://github.com/dkonstantin/flow-reels-studio`, установи Flow Reels по README для моей системы и открой студию.

### macOS

Понадобятся Git, Python 3.11 или 3.12, Node.js, FFmpeg и Google Chrome. Если Python, Node.js или FFmpeg ещё не установлены, выполните `brew install python@3.11 node ffmpeg` после установки [Homebrew](https://brew.sh/).

```bash
git clone https://github.com/dkonstantin/flow-reels-studio.git
cd flow-reels-studio
./setup.sh && ./reel studio --no-open
```

### Windows через WSL 2

Для Windows 10 22H2 и Windows 11 на 64-разрядном ПК с Intel или AMD. Если Ubuntu 24.04 ещё нет, выполните в PowerShell от имени администратора `wsl --install -d Ubuntu-24.04`. Откройте Ubuntu и завершите её первичную настройку. [Инструкция Microsoft](https://learn.microsoft.com/windows/wsl/install)

В терминале Ubuntu:

```bash
cd ~
command -v git >/dev/null || (sudo apt-get update && sudo apt-get install -y git)
git clone https://github.com/dkonstantin/flow-reels-studio.git
cd flow-reels-studio
./windows/setup-wsl.sh && ./reel studio --no-open
```

Установка из чистого клона проверена на macOS. Запуск на физическом Windows-ПК предстоит проверить.

### Первый запуск

Откройте [http://127.0.0.1:8765/](http://127.0.0.1:8765/) или адрес из терминала, если порт уже занят. Студия начнёт с мастера настройки. Для старта можно загрузить готовую озвучку и свои GIF. Ключи нужны для функций, которые обращаются к внешним сервисам.

В следующий раз из папки проекта выполните `./reel studio --no-open`. В Codex достаточно написать «Открой Flow Reels».

[Первые шаги в студии](CLIENT_ONBOARDING.md) · [Диагностика и перенос](PORTABILITY.md)

## Интерфейс

| Первый запуск | Озвучка нового ролика |
| :---: | :---: |
| [![Приветственный экран мастера настройки](docs/screenshots/welcome.jpg)](docs/screenshots/welcome.jpg) | [![Форма ввода основной озвучки и отдельных призывов](docs/screenshots/voice.jpg)](docs/screenshots/voice.jpg) |

## Лицензия

© 2026 Константин Алексеев. Все права защищены. Пробный запуск разрешён на условиях [лицензии Flow Reels](LICENSE.md). Для коммерческого использования свяжитесь с [правообладателем](https://github.com/dkonstantin). У шрифтов и сторонних зависимостей [свои условия](docs/THIRD_PARTY.md).
