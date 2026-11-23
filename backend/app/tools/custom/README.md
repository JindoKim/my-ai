# 나만의 커스텀 툴 추가 가이드

이 폴더(`backend/app/tools/custom/`)에 `.py` 파일을 추가하고, 웹 UI의 **도구 허브 → 커스텀 툴 다시 불러오기** 버튼을 누르면 서버 재시작 없이 즉시 AI가 사용할 수 있습니다.

## 예시 (10줄로 새 툴 만들기)

```python
from app.tools.registry import tool

@tool(label="주사위 굴리기", category="custom", icon="sparkles")
def roll_dice(sides: int = 6) -> str:
    """
    Roll a dice with the given number of sides.
    :param sides: Number of sides on the dice (default 6).
    """
    import random
    return f"{sides}면 주사위 결과: {random.randint(1, max(2, sides))}"
```

- 함수 타입 힌트(`str`, `int`, `float`, `bool`, `list[str]`)와 `:param` docstring으로 Ollama 도구 스키마가 자동 생성됩니다.
- `async def` 비동기 함수도 그대로 지원됩니다.
- 파일 이름이 `_`로 시작하면 자동 로더가 무시합니다.
