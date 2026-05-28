from __future__ import annotations

from fastapi import APIRouter

from app.comfort.tree_library import get_tree_library, get_tree_species_keys

router = APIRouter()


@router.get("/trees/library")
def tree_library() -> dict:
    trees = get_tree_library()
    return {
        "count": len(trees),
        "species_keys": get_tree_species_keys(),
        "trees": trees,
    }
