mergeInto(LibraryManager.library, {
  CampusReportPosition: function (x, z, yaw, height, flying) {
    var campus = window.CampusWeb;
    if (campus && campus.position) campus.position(x, z, yaw, height, flying);
  }
});
