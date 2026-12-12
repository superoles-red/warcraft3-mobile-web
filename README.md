# Warcraft III · Мобильная веб-оболочка

[Открыть в браузере](https://superoles-red.github.io/warcraft3-mobile-web/) · [Samsung и Android](https://superoles-red.github.io/warcraft3-mobile-web/?install=android) · [iPhone](https://superoles-red.github.io/warcraft3-mobile-web/?install=iphone)

Это тестовая сборка до версии 1.0. Движок OpenRealm работает через WebAssembly и WebGL 2. Для запуска нужен подготовленный ZIP из собственной копии Warcraft III. Сайт сохраняет выбранный архив на устройстве. Карты, озвучка, музыка, видео и графика игры в репозиторий не входят.

- На Android откройте ссылку в Chrome, выберите ZIP и нажмите «Установить».
- На iPhone откройте ссылку в Safari, нажмите «Поделиться» → «На экран Домой» → «Добавить». Выберите ZIP после запуска со значка.
- Дождитесь главного меню при первом запуске с интернетом. После этого приложение работает офлайн, пока на устройстве сохраняются данные сайта.

[Заменить ZIP](https://superoles-red.github.io/warcraft3-mobile-web/?files) · [Запустить The Frozen Throne](https://superoles-red.github.io/warcraft3-mobile-web/?edition=tft)

## Компоненты

Основа проекта — [OpenRealm](https://github.com/corepunch/open-realm) и [wc3-wasm](https://github.com/rgnv/wc3-wasm). В этой сборке изменены адресация памяти WebAssembly, инициализация лобби, загрузка ресурсов и работа с мобильным экраном. Лицензии и сведения об авторах находятся в [engine](docs/engine/) и [lib](docs/lib/).

Неофициальный проект. Warcraft III и игровые материалы принадлежат Blizzard Entertainment.
