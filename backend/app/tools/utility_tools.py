from __future__ import annotations

import ast
import math
import operator
from datetime import date, datetime
from zoneinfo import ZoneInfo

from .registry import tool

_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}
_FUNCS = {
    name: getattr(math, name)
    for name in (
        "sqrt", "sin", "cos", "tan", "asin", "acos", "atan",
        "log", "log10", "log2", "exp", "floor", "ceil",
        "factorial", "radians", "degrees", "gcd",
    )
}
_FUNCS.update({"abs": abs, "round": round, "min": min, "max": max})
_CONSTS = {"pi": math.pi, "e": math.e}


def _eval(node):
    if isinstance(node, ast.Expression):
        return _eval(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        left, right = _eval(node.left), _eval(node.right)
        if isinstance(node.op, ast.Pow) and abs(right) > 1000:
            raise ValueError("지수가 너무 큽니다")
        return _OPS[type(node.op)](left, right)
    if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
        return _OPS[type(node.op)](_eval(node.operand))
    if isinstance(node, ast.Name) and node.id in _CONSTS:
        return _CONSTS[node.id]
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS:
        return _FUNCS[node.func.id](*[_eval(a) for a in node.args])
    raise ValueError("허용되지 않는 수식입니다")


@tool(label="현재 시각", category="utility", icon="clock")
def get_current_time(timezone: str = "Asia/Seoul") -> str:
    """
    Get the current date, time, and weekday. Always call this before answering questions about today, now, or relative dates.
    :param timezone: IANA timezone name, e.g. "Asia/Seoul", "America/New_York", "UTC".
    """
    try:
        now = datetime.now(ZoneInfo(timezone))
    except Exception:
        now, timezone = datetime.now(ZoneInfo("Asia/Seoul")), "Asia/Seoul"
    weekdays = ["월", "화", "수", "목", "금", "토", "일"]
    return f"{now:%Y-%m-%d %H:%M:%S} ({weekdays[now.weekday()]}요일, {timezone}, UTC{now:%z})"


@tool(label="계산기", category="utility", icon="calculator")
def calculator(expression: str) -> str:
    """
    Evaluate a math expression accurately. Supports + - * / // % **, parentheses, pi, e, sqrt, sin, cos, log, factorial, round, min, max.
    :param expression: Math expression, e.g. "(1234*5678)/3 + sqrt(2)".
    """
    try:
        expr = expression.replace("^", "**").replace("×", "*").replace("÷", "/")
        result = _eval(ast.parse(expr, mode="eval"))
        if isinstance(result, float) and result.is_integer():
            result = int(result)
        return f"{expression} = {result}"
    except Exception as e:
        return f"계산 오류: {e}"


@tool(label="날짜 계산", category="utility", icon="calendar-days")
def days_between(start_date: str, end_date: str) -> str:
    """
    Calculate the exact number of days between two dates (end_date - start_date).
    :param start_date: Start date in YYYY-MM-DD format.
    :param end_date: End date in YYYY-MM-DD format.
    """
    try:
        d1, d2 = date.fromisoformat(start_date.strip()), date.fromisoformat(end_date.strip())
        return f"{start_date} → {end_date}: {(d2 - d1).days}일"
    except Exception as e:
        return f"날짜 형식 오류 (YYYY-MM-DD): {e}"
