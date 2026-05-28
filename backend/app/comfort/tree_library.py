from __future__ import annotations

from typing import Any

TREE_LIBRARY: list[dict[str, Any]] = [
    {
        "species_key": "platanus_acerifolia",
        "common_name": "London Plane",
        "scientific_name": "Platanus x acerifolia",
        "deciduous": True,
        "height_m": 18.0,
        "canopy_radius_m": 7.0,
        "shade_potential": 0.92,
        "wind_blockage": 0.34,
        "leaf_density": 0.78,
        "drought_tolerance": 0.7,
        "notes": "High-crown urban staple for broad shade and strong heat mitigation.",
    },
    {
        "species_key": "ulmus_pumila",
        "common_name": "Siberian Elm",
        "scientific_name": "Ulmus pumila",
        "deciduous": True,
        "height_m": 14.0,
        "canopy_radius_m": 6.0,
        "shade_potential": 0.82,
        "wind_blockage": 0.28,
        "leaf_density": 0.65,
        "drought_tolerance": 0.85,
        "notes": "Fast canopy formation and resilient in hot, exposed corridors.",
    },
    {
        "species_key": "celtis_australis",
        "common_name": "European Hackberry",
        "scientific_name": "Celtis australis",
        "deciduous": True,
        "height_m": 12.0,
        "canopy_radius_m": 5.0,
        "shade_potential": 0.78,
        "wind_blockage": 0.22,
        "leaf_density": 0.6,
        "drought_tolerance": 0.8,
        "notes": "Balanced shade tree with a relatively open, walkable canopy.",
    },
    {
        "species_key": "gleditsia_triacanthos_inermis",
        "common_name": "Thornless Honeylocust",
        "scientific_name": "Gleditsia triacanthos var. inermis",
        "deciduous": True,
        "height_m": 11.0,
        "canopy_radius_m": 4.8,
        "shade_potential": 0.68,
        "wind_blockage": 0.16,
        "leaf_density": 0.45,
        "drought_tolerance": 0.82,
        "notes": "Light-filtering shade for plazas where airflow should stay strong.",
    },
    {
        "species_key": "pistacia_atlantica",
        "common_name": "Atlas Pistachio",
        "scientific_name": "Pistacia atlantica",
        "deciduous": True,
        "height_m": 10.0,
        "canopy_radius_m": 4.0,
        "shade_potential": 0.62,
        "wind_blockage": 0.14,
        "leaf_density": 0.4,
        "drought_tolerance": 0.9,
        "notes": "Strong drought performer suited to dry heat and low-water planting.",
    },
    {
        "species_key": "cercis_siliquastrum",
        "common_name": "Judas Tree",
        "scientific_name": "Cercis siliquastrum",
        "deciduous": True,
        "height_m": 8.0,
        "canopy_radius_m": 3.5,
        "shade_potential": 0.56,
        "wind_blockage": 0.12,
        "leaf_density": 0.38,
        "drought_tolerance": 0.7,
        "notes": "Smaller accent tree for pocket refuges and edge planting.",
    },
    {
        "species_key": "zelkova_serrata",
        "common_name": "Japanese Zelkova",
        "scientific_name": "Zelkova serrata",
        "deciduous": True,
        "height_m": 16.0,
        "canopy_radius_m": 6.5,
        "shade_potential": 0.88,
        "wind_blockage": 0.27,
        "leaf_density": 0.68,
        "drought_tolerance": 0.75,
        "notes": "Strong street tree with a broad crown and good urban tolerance.",
    },
    {
        "species_key": "tilia_cordata",
        "common_name": "Littleleaf Linden",
        "scientific_name": "Tilia cordata",
        "deciduous": True,
        "height_m": 15.0,
        "canopy_radius_m": 6.0,
        "shade_potential": 0.86,
        "wind_blockage": 0.3,
        "leaf_density": 0.72,
        "drought_tolerance": 0.65,
        "notes": "Classic boulevard shade tree with strong comfort value and canopy density.",
    },
    {
        "species_key": "quercus_ilex",
        "common_name": "Holm Oak",
        "scientific_name": "Quercus ilex",
        "deciduous": False,
        "height_m": 13.0,
        "canopy_radius_m": 5.8,
        "shade_potential": 0.83,
        "wind_blockage": 0.24,
        "leaf_density": 0.7,
        "drought_tolerance": 0.93,
        "notes": "Evergreen comfort tree for year-round shading and dry climates.",
    },
    {
        "species_key": "lagerstroemia_indica",
        "common_name": "Crape Myrtle",
        "scientific_name": "Lagerstroemia indica",
        "deciduous": True,
        "height_m": 6.0,
        "canopy_radius_m": 3.0,
        "shade_potential": 0.48,
        "wind_blockage": 0.08,
        "leaf_density": 0.3,
        "drought_tolerance": 0.8,
        "notes": "Low-canopy ornamental tree for edges, courts, and secondary comfort zones.",
    },
]


def get_tree_library() -> list[dict[str, Any]]:
    return TREE_LIBRARY


def get_tree_species_keys() -> list[str]:
    return [tree["species_key"] for tree in TREE_LIBRARY]


def get_tree_species_by_key(species_key: str) -> dict[str, Any] | None:
    normalized = species_key.strip().lower()
    for tree in TREE_LIBRARY:
        if tree["species_key"] == normalized:
            return tree
    return None
